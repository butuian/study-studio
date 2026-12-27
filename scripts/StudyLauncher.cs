using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class StudyLauncher
{
    [STAThread]
    private static void Main()
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string electronExe = Path.Combine(baseDir, "node_modules", "electron", "dist", "electron.exe");
        string distIndex = Path.Combine(baseDir, "dist", "index.html");

        if (!File.Exists(electronExe) || !File.Exists(distIndex))
        {
            MessageBox.Show(
                "未找到运行环境或构建产物。\n请先在项目目录执行：\n\nnpm install\nnpm run build",
                "Study Studio",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information
            );
            return;
        }

        var psi = new ProcessStartInfo
        {
            FileName = electronExe,
            Arguments = ". --no-sandbox",
            WorkingDirectory = baseDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden
        };
        psi.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");

        try
        {
            Process.Start(psi);
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                "启动 Study Studio 失败：" + ex.Message,
                "Study Studio",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
        }
    }
}
