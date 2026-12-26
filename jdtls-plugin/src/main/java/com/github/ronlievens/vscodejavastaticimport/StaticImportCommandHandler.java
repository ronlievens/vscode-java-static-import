package com.github.ronlievens.vscodejavastaticimport;

import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import javax.lang.model.SourceVersion;

import org.eclipse.core.runtime.CoreException;
import org.eclipse.core.runtime.IProgressMonitor;
import org.eclipse.core.runtime.OperationCanceledException;
import org.eclipse.core.runtime.ProgressMonitorWrapper;
import org.eclipse.jdt.core.Flags;
import org.eclipse.jdt.core.ICompilationUnit;
import org.eclipse.jdt.core.IField;
import org.eclipse.jdt.core.IJavaElement;
import org.eclipse.jdt.core.IJavaProject;
import org.eclipse.jdt.core.IMember;
import org.eclipse.jdt.core.IMethod;
import org.eclipse.jdt.core.IPackageFragment;
import org.eclipse.jdt.core.IType;
import org.eclipse.jdt.core.JavaModelException;
import org.eclipse.jdt.core.Signature;
import org.eclipse.jdt.core.dom.CompilationUnit;
import org.eclipse.jdt.core.dom.IBinding;
import org.eclipse.jdt.core.dom.ImportDeclaration;
import org.eclipse.jdt.core.dom.rewrite.ImportRewrite;
import org.eclipse.jdt.core.manipulation.CoreASTProvider;
import org.eclipse.jdt.core.search.IJavaSearchConstants;
import org.eclipse.jdt.core.search.IJavaSearchScope;
import org.eclipse.jdt.core.search.SearchEngine;
import org.eclipse.jdt.core.search.SearchMatch;
import org.eclipse.jdt.core.search.SearchParticipant;
import org.eclipse.jdt.core.search.SearchPattern;
import org.eclipse.jdt.core.search.SearchRequestor;
import org.eclipse.jdt.ls.core.internal.IDelegateCommandHandler;
import org.eclipse.jdt.ls.core.internal.JDTUtils;
import org.eclipse.jdt.ls.core.internal.TextEditConverter;
import org.eclipse.jdt.ls.core.internal.managers.ProjectsManager;
import org.eclipse.lsp4j.WorkspaceEdit;
import org.eclipse.text.edits.TextEdit;

/** Finds and applies static imports for {@code java.staticimport.*} commands. */
public final class StaticImportCommandHandler implements IDelegateCommandHandler {

    private static final String FIND_COMMAND = "java.staticimport.find";
    private static final String APPLY_COMMAND = "java.staticimport.apply";
    private static final int MATCH_RULE = SearchPattern.R_EXACT_MATCH | SearchPattern.R_CASE_SENSITIVE;
    private static final int DEFAULT_MAX_RESULTS = 50;

    record Candidate(String name, String kind, String declaringType, String signature, String importStatement) {}
    record Results(List<Candidate> candidates, boolean hasMore) {}

    @Override
    public Object executeCommand(String commandId, List<Object> arguments, IProgressMonitor monitor) throws Exception {
        if (FIND_COMMAND.equals(commandId)) {
            return findCommand(arguments, monitor);
        }
        if (APPLY_COMMAND.equals(commandId)) {
            return applyCommand(arguments, monitor);
        }
        throw new IllegalArgumentException("Unsupported command: " + commandId);
    }

    private static Results findCommand(List<Object> arguments, IProgressMonitor monitor) throws Exception {
        if (arguments == null || arguments.size() < 2 || arguments.size() > 4
                || !(arguments.get(0) instanceof String documentUri)
                || !(arguments.get(1) instanceof String simpleName)) {
            throw new IllegalArgumentException("Expected a Java source URI, static member name, optional limit and kind.");
        }
        if (!isJavaIdentifier(simpleName)) {
            throw new IllegalArgumentException("The static member name must be a valid Java identifier.");
        }
        int maxResults = arguments.size() >= 3
                ? parseMaxResults(arguments.get(2))
                : DEFAULT_MAX_RESULTS;

        Object kind = arguments.size() == 4 ? arguments.get(3) : null;
        return findStaticMembers(resolve(documentUri), simpleName, maxResults, kind, monitor);
    }

    private static ICompilationUnit resolve(String uri) {
        String scheme;
        try {
            scheme = URI.create(uri).getScheme();
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Invalid Java source URI.", e);
        }
        if (!"file".equals(scheme)) throw new IllegalArgumentException("Expected a file URI.");
        ICompilationUnit unit = JDTUtils.resolveCompilationUnit(uri);
        if (unit == null || !unit.getElementName().endsWith(".java") || !workspaceProject(unit.getJavaProject())) {
            throw new IllegalArgumentException("Open a Java source file in a workspace project.");
        }
        return unit;
    }

    static boolean workspaceProject(IJavaProject project) {
        return project != null && project.exists() && project.getProject().isOpen()
                && !ProjectsManager.DEFAULT_PROJECT_NAME.equals(project.getElementName());
    }

    private static int parseMaxResults(Object value) {
        if (!(value instanceof Number number)) {
            throw new IllegalArgumentException("The static member result limit must be an integer from 1 to 500.");
        }
        double numericValue = number.doubleValue();
        if (!Double.isFinite(numericValue) || numericValue < 1 || numericValue > 500
                || numericValue != Math.rint(numericValue)) {
            throw new IllegalArgumentException("The static member result limit must be an integer from 1 to 500.");
        }
        return (int) numericValue;
    }

    private static WorkspaceEdit applyCommand(List<Object> arguments, IProgressMonitor monitor) throws Exception {
        if (arguments == null || arguments.size() != 4
                || !(arguments.get(0) instanceof String documentUri)
                || !(arguments.get(1) instanceof String declaringType)
                || !(arguments.get(2) instanceof String memberName)
                || !(arguments.get(3) instanceof String kind)) {
            throw new IllegalArgumentException("Expected a Java source URI, declaring type, member name, and member kind.");
        }
        if (!isJavaIdentifier(memberName) || !isQualifiedJavaName(declaringType)
                || !("field".equals(kind) || "method".equals(kind))) {
            throw new IllegalArgumentException("Invalid static import candidate.");
        }

        ICompilationUnit unit = resolve(documentUri);
        IType owner = unit.getJavaProject().findType(declaringType);
        if (owner == null || !owner.exists() || !accessible(owner, ((IPackageFragment) unit.getParent()).getElementName())) {
            throw new IllegalArgumentException("Missing or inaccessible type: " + declaringType);
        }
        CompilationUnit ast = CoreASTProvider.getInstance().getAST(
                unit, CoreASTProvider.WAIT_YES, monitor);
        if (ast == null) {
            throw new IllegalStateException("Could not obtain the Java syntax tree for: " + documentUri);
        }

        boolean field = "field".equals(kind);
        if (alreadyImported(ast, declaringType, memberName, field)) return null;
        ImportRewrite imports = ImportRewrite.create(ast, true);
        if (!memberName.equals(imports.addStaticImport(declaringType, memberName, field))) {
            throw new IllegalArgumentException("Cannot import " + memberName + " unqualified.");
        }
        TextEdit edit = imports.rewriteImports(monitor);
        var changes = new TextEditConverter(unit, edit).convert();
        return changes.isEmpty() ? null : new WorkspaceEdit(Map.of(documentUri, changes));
    }

    static boolean alreadyImported(CompilationUnit ast, String declaringType, String memberName, boolean field) {
        boolean covered = false;
        for (Object entry : ast.imports()) {
            ImportDeclaration existing = (ImportDeclaration) entry;
            if (!existing.isStatic()) continue;
            String name = existing.getName().getFullyQualifiedName();
            if (existing.isOnDemand()) {
                covered |= name.equals(declaringType);
            } else if (name.endsWith("." + memberName)) {
                if (name.equals(declaringType + "." + memberName)) return true;
                if (field) {
                    IBinding binding = existing.resolveBinding();
                    if (binding != null && binding.getKind() != IBinding.VARIABLE) continue;
                    throw new IllegalArgumentException("Conflicting static import: " + name);
                }
            }
        }
        return covered;
    }

    static SearchPattern pattern(String name, Object kind) {
        if (kind == null) {
            return SearchPattern.createOrPattern(pattern(name, "field"), pattern(name, "method"));
        }
        int target;
        if ("method".equals(kind)) target = IJavaSearchConstants.METHOD;
        else if ("field".equals(kind)) target = IJavaSearchConstants.FIELD;
        else throw new IllegalArgumentException("Invalid member kind.");
        return SearchPattern.createPattern(name, target, IJavaSearchConstants.DECLARATIONS, MATCH_RULE);
    }

    private static Results findStaticMembers(ICompilationUnit unit, String name, int limit,
            Object kind, IProgressMonitor monitor) throws CoreException {
        String currentPackage = ((IPackageFragment) unit.getParent()).getElementName();
        Map<String, Candidate> found = new TreeMap<>();
        IProgressMonitor budget = searchMonitor(monitor, System.nanoTime() + 2_000_000_000L);
        try {
            new SearchEngine().search(pattern(name, kind),
                    new SearchParticipant[] { SearchEngine.getDefaultSearchParticipant() },
                    SearchEngine.createJavaSearchScope(new IJavaElement[] { unit.getJavaProject() },
                            IJavaSearchScope.SOURCES | IJavaSearchScope.APPLICATION_LIBRARIES
                                    | IJavaSearchScope.SYSTEM_LIBRARIES | IJavaSearchScope.REFERENCED_PROJECTS),
                    new SearchRequestor() {
                        @Override
                        public void acceptSearchMatch(SearchMatch match) {
                            if (budget.isCanceled()) throw new OperationCanceledException();
                            try {
                                if (match.getElement() instanceof IMember member) {
                                    collect(found, member, currentPackage, limit);
                                }
                            } catch (JavaModelException ignored) {
                                // A stale index entry must not discard other matches.
                            }
                        }
                    }, budget);
            if (budget.isCanceled()) throw new OperationCanceledException();
        } catch (OperationCanceledException e) {
            return partialResults(found, monitor, e);
        } catch (ResultLimitReached ignored) {
            return new Results(List.copyOf(found.values()), true);
        }
        return new Results(List.copyOf(found.values()), false);
    }

    static Results partialResults(Map<String, Candidate> found, IProgressMonitor monitor, OperationCanceledException e) {
        if (monitor != null && monitor.isCanceled()) throw e;
        return new Results(List.copyOf(found.values()), true);
    }

    static void collect(Map<String, Candidate> found, IMember member, String currentPackage, int limit)
            throws JavaModelException {
        int flags = member.getFlags();
        if (Flags.isPrivate(flags) || (!Flags.isStatic(flags) && !(member instanceof IField))) return;
        IType owner = member.getDeclaringType();
        if (owner == null || !(member instanceof IMethod || member instanceof IField)) return;
        boolean constant = member instanceof IField field && (field.isEnumConstant() || owner.isInterface());
        if (!constant && !Flags.isStatic(flags)) return;
        if (!constant && !Flags.isPublic(flags) && !owner.isInterface()
                && !currentPackage.equals(owner.getPackageFragment().getElementName())) return;
        if (!accessible(owner, currentPackage)) return;

        String typeName = owner.getFullyQualifiedName('.');
        String name = member.getElementName();
        String statement = "import static " + typeName + "." + name + ";";
        if (found.containsKey(statement)) return;
        if (!isJavaIdentifier(name) || !isQualifiedJavaName(typeName)) return;
        if (found.size() == limit) throw new ResultLimitReached();
        boolean method = member instanceof IMethod;
        String signature = method ? Signature.toString(((IMethod) member).getSignature(), name, null, false, true)
                : Signature.toString(((IField) member).getTypeSignature());
        found.put(statement, new Candidate(name, method ? "method" : "field", typeName, signature, statement));
    }

    private static boolean accessible(IType owner, String currentPackage) throws JavaModelException {
        IPackageFragment pkg = owner.getPackageFragment();
        if (pkg.isDefaultPackage()) return false;
        boolean samePackage = currentPackage.equals(pkg.getElementName());
        for (IType type = owner; type != null; type = type.getDeclaringType()) {
            int modifiers = type.getFlags();
            if (Flags.isPrivate(modifiers) || type.isLocal() || type.isAnonymous()) return false;
            if (!samePackage && !Flags.isPublic(modifiers)
                    && !(type.getDeclaringType() != null && type.getDeclaringType().isInterface())) return false;
        }
        return true;
    }

    static IProgressMonitor searchMonitor(IProgressMonitor parent, long deadline) {
        return new ProgressMonitorWrapper(IProgressMonitor.nullSafe(parent)) {
            @Override
            public boolean isCanceled() {
                return System.nanoTime() - deadline >= 0 || super.isCanceled();
            }
        };
    }

    static final class ResultLimitReached extends RuntimeException {
        private static final long serialVersionUID = 1L;
    }

    static boolean isJavaIdentifier(String value) {
        return SourceVersion.isIdentifier(value) && !SourceVersion.isKeyword(value)
                && value.codePoints().noneMatch(Character::isIdentifierIgnorable);
    }

    private static boolean isQualifiedJavaName(String value) {
        if (value.isEmpty()) {
            return false;
        }
        for (String segment : value.split("\\.", -1)) {
            if (!isJavaIdentifier(segment)) {
                return false;
            }
        }
        return true;
    }
}
