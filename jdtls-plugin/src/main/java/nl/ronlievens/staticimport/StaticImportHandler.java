package nl.ronlievens.staticimport;

import java.util.List;

import org.eclipse.core.runtime.IProgressMonitor;
import org.eclipse.core.runtime.OperationCanceledException;
import org.eclipse.jdt.core.ICompilationUnit;
import org.eclipse.jdt.core.IJavaProject;
import org.eclipse.jdt.core.JavaModelException;
import org.eclipse.jdt.ls.core.internal.IDelegateCommandHandler;
import org.eclipse.jdt.ls.core.internal.JDTUtils;

import com.google.gson.JsonObject;

@SuppressWarnings("restriction")
public final class StaticImportHandler implements IDelegateCommandHandler {
    @Override
    public String executeCommand(String command, List<Object> arguments, IProgressMonitor monitor)
            throws JavaModelException {
        if (!"java.staticimport.find".equals(command) || arguments == null || arguments.size() != 1
                || !(arguments.get(0) instanceof String uri) || uri.isBlank()) {
            throw new IllegalArgumentException("Expected java.staticimport.find with one Java file URI.");
        }
        if (monitor != null && monitor.isCanceled()) {
            throw new OperationCanceledException();
        }

        ICompilationUnit unit = JDTUtils.resolveCompilationUnit(uri);
        IJavaProject project = unit == null ? null : unit.getJavaProject();
        if (project == null || !project.exists()) {
            throw new IllegalStateException("No Java project found. Wait for project import and retry.");
        }

        JsonObject result = new JsonObject();
        result.addProperty("projectName", project.getElementName());
        result.addProperty("classpathEntryCount", project.getResolvedClasspath(true).length);
        return result.toString();
    }
}
