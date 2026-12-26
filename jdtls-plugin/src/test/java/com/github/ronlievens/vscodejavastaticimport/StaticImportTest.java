package com.github.ronlievens.vscodejavastaticimport;

import static com.github.ronlievens.vscodejavastaticimport.StaticImportCommandHandler.*;

import java.lang.reflect.Proxy;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.eclipse.core.resources.IProject;
import org.eclipse.jdt.core.*;
import org.eclipse.jdt.core.dom.AST;
import org.eclipse.jdt.core.dom.ImportDeclaration;

public class StaticImportTest {
    private static <T> T stub(Class<T> type, Map<String, Object> values) {
        return type.cast(Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] { type },
                (proxy, method, args) -> values.get(method.getName())));
    }

    private static IMethod method(String pkg, String type, int flags) {
        IPackageFragment fragment = stub(IPackageFragment.class, Map.of(
                "isDefaultPackage", pkg.isEmpty(), "getElementName", pkg));
        IType owner = stub(IType.class, Map.of("getPackageFragment", fragment, "getFlags", Flags.AccPublic,
                "isInterface", false, "isLocal", false, "isAnonymous", false, "getFullyQualifiedName", pkg + "." + type));
        return stub(IMethod.class, Map.of("getDeclaringType", owner, "getFlags", flags | Flags.AccStatic,
                "getElementName", "foo", "getSignature", "()V"));
    }

    @SuppressWarnings("unchecked")
    private static void imports() {
        AST ast = AST.newAST(AST.getJLSLatest(), false);
        var unit = ast.newCompilationUnit();
        ImportDeclaration entry = ast.newImportDeclaration();
        entry.setStatic(true);
        entry.setName(ast.newName("p.Util.foo"));
        unit.imports().add(entry);
        assert alreadyImported(unit, "p.Util", "foo", true);
        assert !alreadyImported(unit, "p.Util", "bar", true);
        assert !alreadyImported(unit, "p.Other", "foo", false);
        try {
            alreadyImported(unit, "p.Other", "foo", true);
            throw new AssertionError("Conflicting field import accepted");
        } catch (IllegalArgumentException expected) {}
        entry.setOnDemand(true);
        entry.setName(ast.newName("p.Util"));
        assert alreadyImported(unit, "p.Util", "foo", true);
    }

    private static IJavaProject project(String name, boolean exists, boolean open) {
        return stub(IJavaProject.class, Map.of("getElementName", name, "exists", exists,
                "getProject", stub(IProject.class, Map.of("isOpen", open))));
    }

    public static void main(String[] args) throws Exception {
        imports();
        try {
            new StaticImportCommandHandler().executeCommand("java.staticimport.find", List.of("untitled:Test.java", "foo"), null);
            throw new AssertionError("Non-file URI accepted");
        } catch (IllegalArgumentException expected) {
            assert expected.getMessage().contains("file URI");
        }
        assert workspaceProject(project("app", true, true));
        assert !workspaceProject(project("app", false, true));
        assert !workspaceProject(project("app", true, false));
        assert !workspaceProject(project("jdt.ls-java-project", true, true));
        collect(new HashMap<>(), stub(IMethod.class, Map.of("getFlags", Flags.AccPublic)), "p", 1);
        assert isJavaIdentifier("β_1") && !isJavaIdentifier("class") && !isJavaIdentifier("true");
        assert !isJavaIdentifier("a\u202Eb") && !isJavaIdentifier("x\u200Dy") && !isJavaIdentifier("a\0b");
        assert searchMonitor(null, System.nanoTime()).isCanceled();
        var parent = new org.eclipse.core.runtime.NullProgressMonitor();
        var budget = searchMonitor(parent, System.nanoTime() + 2_000_000_000L);
        assert !budget.isCanceled();
        parent.setCanceled(true);
        assert budget.isCanceled();
        var found = new HashMap<String, Candidate>();
        IMethod protectedMethod = method("p", "Base", Flags.AccProtected);
        collect(found, protectedMethod, "other", 1);
        collect(found, method("", "Util", Flags.AccPublic), "", 1);
        assert found.isEmpty();
        collect(found, protectedMethod, "p", 1);
        collect(found, protectedMethod, "p", 1);
        assert found.size() == 1;
        try {
            collect(found, method("p", "Other", Flags.AccPublic), "p", 1);
            throw new AssertionError("Limit missed");
        } catch (ResultLimitReached expected) {}
        found.clear();
        collect(found, method("p", "Util", Flags.AccPublic), "", 1);
        collect(found, method("p", "Bad\u202EName", Flags.AccPublic), "", 1);
        var cancelled = new org.eclipse.core.runtime.OperationCanceledException();
        var partial = partialResults(found, null, cancelled);
        assert partial.hasMore() && partial.candidates().size() == 1;
        try {
            partialResults(found, parent, cancelled);
            throw new AssertionError("Client cancellation swallowed");
        } catch (org.eclipse.core.runtime.OperationCanceledException expected) {
            assert expected == cancelled;
        }
        assert found.containsKey("import static p.Util.foo;");
        assert pattern("foo", "method").getClass() != pattern("foo", "field").getClass();
        assert pattern("foo", null) != null;
    }
}
