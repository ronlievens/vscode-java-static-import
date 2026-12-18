package com.github.ronlievens.vscodejavastaticimport;

import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;

import org.eclipse.core.runtime.CoreException;
import org.eclipse.core.runtime.IProgressMonitor;
import org.eclipse.core.runtime.OperationCanceledException;
import org.eclipse.jdt.core.Flags;
import org.eclipse.jdt.core.ICompilationUnit;
import org.eclipse.jdt.core.IField;
import org.eclipse.jdt.core.IJavaElement;
import org.eclipse.jdt.core.IJavaProject;
import org.eclipse.jdt.core.IMember;
import org.eclipse.jdt.core.IMethod;
import org.eclipse.jdt.core.IPackageFragment;
import org.eclipse.jdt.core.IType;
import org.eclipse.jdt.core.ITypeHierarchy;
import org.eclipse.jdt.core.JavaModelException;
import org.eclipse.jdt.core.Signature;
import org.eclipse.jdt.core.dom.CompilationUnit;
import org.eclipse.jdt.core.dom.rewrite.ImportRewrite;
import org.eclipse.jdt.core.manipulation.CoreASTProvider;
import org.eclipse.jdt.core.search.IJavaSearchConstants;
import org.eclipse.jdt.core.search.SearchEngine;
import org.eclipse.jdt.core.search.SearchMatch;
import org.eclipse.jdt.core.search.SearchParticipant;
import org.eclipse.jdt.core.search.SearchPattern;
import org.eclipse.jdt.core.search.SearchRequestor;
import org.eclipse.jdt.ls.core.internal.IDelegateCommandHandler;
import org.eclipse.jdt.ls.core.internal.JDTUtils;
import org.eclipse.jdt.ls.core.internal.TextEditConverter;
import org.eclipse.lsp4j.WorkspaceEdit;
import org.eclipse.text.edits.TextEdit;

/** Finds and applies static imports for {@code java.staticimport.*} commands. */
public final class StaticImportCommandHandler implements IDelegateCommandHandler {

    private static final String FIND_COMMAND = "java.staticimport.find";
    private static final String APPLY_COMMAND = "java.staticimport.apply";
    private static final int MATCH_RULE = SearchPattern.R_EXACT_MATCH | SearchPattern.R_CASE_SENSITIVE;
    private static final int DEFAULT_MAX_RESULTS = 50;

    /** Serialized to JSON for the VS Code client; keep in sync with {@code StaticImportCandidate} in extension.ts. */
    record Candidate(String name, String kind, String declaringType, String signature, String importStatement) {
    }

    private static final Comparator<Candidate> ORDER = Comparator
            .comparing(Candidate::declaringType)
            .thenComparing(Candidate::name)
            .thenComparing(Candidate::kind)
            .thenComparing(Candidate::signature);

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

    private static List<Candidate> findCommand(List<Object> arguments, IProgressMonitor monitor) throws Exception {
        if (arguments == null || (arguments.size() != 2 && arguments.size() != 3)
                || !(arguments.get(0) instanceof String documentUri)
                || !(arguments.get(1) instanceof String simpleName)) {
            throw new IllegalArgumentException("Expected a Java source URI, static member name, and optional result limit.");
        }
        if (!isJavaIdentifier(simpleName)) {
            throw new IllegalArgumentException("The static member name must be a valid Java identifier.");
        }
        int maxResults = arguments.size() == 3
                ? parseMaxResults(arguments.get(2))
                : DEFAULT_MAX_RESULTS;

        ICompilationUnit unit = JDTUtils.resolveCompilationUnit(documentUri);
        if (unit == null) {
            throw new IllegalArgumentException("Not a Java source file: " + documentUri);
        }
        return findStaticMembers(unit, simpleName, maxResults, monitor);
    }

    private static int parseMaxResults(Object value) {
        if (!(value instanceof Number number)) {
            throw new IllegalArgumentException("The static member result limit must be a positive integer.");
        }
        double numericValue = number.doubleValue();
        if (!Double.isFinite(numericValue) || numericValue < 1 || numericValue > Integer.MAX_VALUE
                || numericValue != Math.rint(numericValue)) {
            throw new IllegalArgumentException("The static member result limit must be a positive integer.");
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

        ICompilationUnit unit = JDTUtils.resolveCompilationUnit(documentUri);
        if (unit == null) {
            throw new IllegalArgumentException("Not a Java source file: " + documentUri);
        }

        CompilationUnit ast = CoreASTProvider.getInstance().getAST(
                unit, CoreASTProvider.WAIT_YES, monitor);
        if (ast == null) {
            throw new IllegalStateException("Could not obtain the Java syntax tree for: " + documentUri);
        }

        ImportRewrite imports = ImportRewrite.create(ast, true);
        imports.addStaticImport(declaringType, memberName, "field".equals(kind));
        TextEdit edit = imports.rewriteImports(monitor);
        WorkspaceEdit workspaceEdit = new WorkspaceEdit();
        workspaceEdit.setChanges(java.util.Map.of(
                documentUri,
                new TextEditConverter(unit, edit).convert()));
        return workspaceEdit;
    }

    private static List<Candidate> findStaticMembers(
            ICompilationUnit unit,
            String name,
            int maxResults,
            IProgressMonitor monitor) throws CoreException {
        IJavaProject project = unit.getJavaProject();
        String currentPackage = unit.getParent() instanceof IPackageFragment packageFragment
                ? packageFragment.getElementName()
                : "";
        Set<IType> accessibleSuperTypes = new HashSet<>();
        for (IType currentType : unit.getAllTypes()) {
            checkCanceled(monitor);
            ITypeHierarchy hierarchy = currentType.newSupertypeHierarchy(monitor);
            accessibleSuperTypes.addAll(Arrays.asList(hierarchy.getAllSuperclasses(currentType)));
        }

        SearchPattern pattern = SearchPattern.createOrPattern(
                SearchPattern.createPattern(name, IJavaSearchConstants.FIELD, IJavaSearchConstants.DECLARATIONS, MATCH_RULE),
                SearchPattern.createPattern(name, IJavaSearchConstants.METHOD, IJavaSearchConstants.DECLARATIONS, MATCH_RULE));

        // A TreeSet sorts and drops duplicates (e.g. the same class on two classpath entries) in one go.
        Set<Candidate> candidates = new TreeSet<>(ORDER);
        try {
            new SearchEngine().search(
                    pattern,
                    new SearchParticipant[] { SearchEngine.getDefaultSearchParticipant() },
                    SearchEngine.createJavaSearchScope(new IJavaElement[] { project }),
                    new SearchRequestor() {
                        @Override
                        public void acceptSearchMatch(SearchMatch match) throws CoreException {
                            checkCanceled(monitor);
                            Object element = match.getElement();
                            Candidate found = null;
                            if (element instanceof IMethod method
                                    && isImportableStatic(method, currentPackage, accessibleSuperTypes)) {
                                String signature = Signature.toString(
                                        method.getSignature(), method.getElementName(), null, false, true);
                                found = candidate(method, "method", signature);
                            } else if (element instanceof IField field
                                    && isImportableStatic(field, currentPackage, accessibleSuperTypes)) {
                                found = candidate(field, "field", Signature.toString(field.getTypeSignature()));
                            }
                            if (found != null && candidates.add(found) && candidates.size() >= maxResults) {
                                throw new ResultLimitReached();
                            }
                        }
                    },
                    monitor);
        } catch (ResultLimitReached ignored) {
            // Return the first bounded set of candidates rather than blocking the language server.
        }
        return List.copyOf(candidates);
    }

    /**
     * For source members JDT only reports explicitly written modifiers, so constants declared in an
     * interface and enum constants have no {@code static} flag even though they are static.
     */
    private static boolean isImportableStatic(
            IMember member,
            String currentPackage,
            Set<IType> accessibleSuperTypes) throws JavaModelException {
        int flags = member.getFlags();
        if (Flags.isPrivate(flags)) {
            return false;
        }
        boolean implicitStatic = member instanceof IField field
                && (field.isEnumConstant() || field.getDeclaringType().isInterface());
        if (!Flags.isStatic(flags) && !implicitStatic) {
            return false;
        }

        IType declaringType = member.getDeclaringType();
        if (!isTypeAccessible(declaringType, currentPackage, accessibleSuperTypes)) {
            return false;
        }
        boolean samePackage = currentPackage.equals(declaringType.getPackageFragment().getElementName());
        if (declaringType.isInterface() || (member instanceof IField field && field.isEnumConstant())) {
            return true;
        }
        if (Flags.isPublic(flags)) {
            return true;
        }
        if (Flags.isProtected(flags)) {
            return samePackage || accessibleSuperTypes.contains(declaringType);
        }
        return samePackage;
    }

    private static boolean isTypeAccessible(
            IType type,
            String currentPackage,
            Set<IType> accessibleSuperTypes) throws JavaModelException {
        for (IType declaringType = type; declaringType != null; declaringType = declaringType.getDeclaringType()) {
            int flags = declaringType.getFlags();
            if (Flags.isPrivate(flags)) {
                return false;
            }
            if (Flags.isPublic(flags)) {
                continue;
            }
            String declaringPackage = declaringType.getPackageFragment().getElementName();
            if (currentPackage.equals(declaringPackage)) {
                continue;
            }
            if (Flags.isProtected(flags) && accessibleSuperTypes.contains(declaringType)) {
                continue;
            }
            return false;
        }
        return true;
    }

    private static void checkCanceled(IProgressMonitor monitor) {
        if (monitor != null && monitor.isCanceled()) {
            throw new OperationCanceledException();
        }
    }

    private static final class ResultLimitReached extends RuntimeException {
        private static final long serialVersionUID = 1L;
    }

    private static Candidate candidate(IMember member, String kind, String signature) {
        String typeName = member.getDeclaringType().getFullyQualifiedName('.');
        String name = member.getElementName();
        return new Candidate(name, kind, typeName, signature, "import static " + typeName + "." + name + ";");
    }

    private static boolean isJavaIdentifier(String value) {
        return !value.isEmpty()
                && Character.isJavaIdentifierStart(value.codePointAt(0))
                && value.codePoints().skip(1).allMatch(Character::isJavaIdentifierPart);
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
