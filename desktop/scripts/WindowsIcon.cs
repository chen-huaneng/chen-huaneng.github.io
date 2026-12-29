using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class StudioWindowsIcon
{
    private const int IconType = 3, GroupIconType = 14;
    private static readonly int[] Sizes = { 16, 20, 24, 32, 40, 48, 64, 128, 256 };

    public static int Main(string[] args)
    {
        if (args.Length != 3)
        {
            Console.Error.WriteLine("Usage: WindowsIcon.exe <executable> <source.png> <output.ico>");
            return 1;
        }
        try
        {
            Apply(Path.GetFullPath(args[0]), Path.GetFullPath(args[1]), Path.GetFullPath(args[2]));
            Console.WriteLine("Blog Studio Windows icon embedded and verified.");
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }

    private delegate bool NameCallback(IntPtr module, IntPtr type, IntPtr name, IntPtr param);
    private delegate bool LanguageCallback(IntPtr module, IntPtr type, IntPtr name, ushort language, IntPtr param);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool FreeLibrary(IntPtr module);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool EnumResourceNames(IntPtr module, IntPtr type, NameCallback callback, IntPtr param);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool EnumResourceLanguages(IntPtr module, IntPtr type, IntPtr name, LanguageCallback callback, IntPtr param);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr BeginUpdateResource(string file, bool deleteExisting);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool UpdateResource(IntPtr update, IntPtr type, IntPtr name, ushort language, byte[] data, uint size);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool EndUpdateResource(IntPtr update, bool discard);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr FindResourceEx(IntPtr module, IntPtr type, IntPtr name, ushort language);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint SizeofResource(IntPtr module, IntPtr resource);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr LoadResource(IntPtr module, IntPtr resource);
    [DllImport("kernel32.dll")]
    private static extern IntPtr LockResource(IntPtr resource);

    private sealed class Group
    {
        public int Id;
        public string Name;
        public readonly List<ushort> Languages = new List<ushort>();
        public IntPtr Pointer { get { return Name == null ? new IntPtr(Id) : Marshal.StringToHGlobalUni(Name); } }
        public void Release(IntPtr ptr) { if (Name != null) Marshal.FreeHGlobal(ptr); }
    }

    private static IntPtr OpenResources(string file)
    {
        IntPtr module = LoadLibraryEx(file, IntPtr.Zero, 0x00000002 | 0x00000020);
        if (module == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot open executable resources");
        return module;
    }

    private static List<Group> ReadGroups(string file, HashSet<int> existingIds)
    {
        var groups = new List<Group>();
        IntPtr module = OpenResources(file);
        try
        {
            EnumResourceNames(module, new IntPtr(IconType), delegate(IntPtr m, IntPtr t, IntPtr n, IntPtr p)
            {
                if (n.ToInt64() <= 65535) existingIds.Add(n.ToInt32());
                return true;
            }, IntPtr.Zero);
            bool success = EnumResourceNames(module, new IntPtr(GroupIconType), delegate(IntPtr m, IntPtr t, IntPtr n, IntPtr p)
            {
                var group = new Group();
                if (n.ToInt64() <= 65535) group.Id = n.ToInt32();
                else group.Name = Marshal.PtrToStringUni(n);
                EnumResourceLanguages(m, t, n, delegate(IntPtr lm, IntPtr lt, IntPtr ln, ushort language, IntPtr lp)
                {
                    group.Languages.Add(language);
                    return true;
                }, IntPtr.Zero);
                groups.Add(group);
                return true;
            }, IntPtr.Zero);
            if (!success && groups.Count == 0)
            {
                int error = Marshal.GetLastWin32Error();
                if (error != 1813 && error != 1814) throw new Win32Exception(error, "Cannot enumerate icon groups");
            }
        }
        finally { FreeLibrary(module); }
        if (groups.Count == 0)
        {
            var group = new Group { Id = 1 };
            group.Languages.Add(0);
            groups.Add(group);
        }
        foreach (Group group in groups)
            if (group.Languages.Count == 0) throw new InvalidOperationException("No language found for an executable icon group.");
        return groups;
    }

    private static byte[][] CreateImages(string source)
    {
        var images = new byte[Sizes.Length][];
        using (var original = Image.FromFile(source))
        {
            for (int i = 0; i < Sizes.Length; i++)
            {
                int size = Sizes[i];
                using (var bitmap = new Bitmap(size, size, PixelFormat.Format32bppArgb))
                using (var graphics = Graphics.FromImage(bitmap))
                using (var stream = new MemoryStream())
                {
                    graphics.Clear(Color.Transparent);
                    graphics.CompositingMode = CompositingMode.SourceCopy;
                    graphics.CompositingQuality = CompositingQuality.HighQuality;
                    graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    double scale = Math.Min((double)size / original.Width, (double)size / original.Height);
                    int width = Math.Max(1, (int)Math.Round(original.Width * scale));
                    int height = Math.Max(1, (int)Math.Round(original.Height * scale));
                    graphics.DrawImage(original, (size - width) / 2, (size - height) / 2, width, height);
                    bitmap.Save(stream, ImageFormat.Png);
                    images[i] = stream.ToArray();
                }
            }
        }
        return images;
    }

    private static byte[] DirectoryBytes(byte[][] images, int[] ids, bool executableGroup)
    {
        using (var stream = new MemoryStream())
        using (var writer = new BinaryWriter(stream))
        {
            writer.Write((ushort)0);
            writer.Write((ushort)1);
            writer.Write((ushort)Sizes.Length);
            uint offset = (uint)(6 + Sizes.Length * 16);
            for (int i = 0; i < Sizes.Length; i++)
            {
                byte dimension = Sizes[i] == 256 ? (byte)0 : (byte)Sizes[i];
                writer.Write(dimension);
                writer.Write(dimension);
                writer.Write((byte)0);
                writer.Write((byte)0);
                writer.Write((ushort)1);
                writer.Write((ushort)32);
                writer.Write((uint)images[i].Length);
                if (executableGroup) writer.Write((ushort)ids[i]);
                else { writer.Write(offset); offset += (uint)images[i].Length; }
            }
            if (!executableGroup)
                foreach (byte[] image in images) writer.Write(image);
            writer.Flush();
            return stream.ToArray();
        }
    }

    private static void WriteResource(IntPtr update, int type, IntPtr name, ushort language, byte[] bytes)
    {
        if (!UpdateResource(update, new IntPtr(type), name, language, bytes, (uint)bytes.Length))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot replace executable icon resource");
    }

    private static void VerifyResource(IntPtr module, int type, IntPtr name, ushort language, byte[] expected)
    {
        IntPtr resource = FindResourceEx(module, new IntPtr(type), name, language);
        if (resource == IntPtr.Zero || SizeofResource(module, resource) != expected.Length)
            throw new InvalidOperationException("Embedded icon resource is missing or has an incorrect size.");
        IntPtr data = LockResource(LoadResource(module, resource));
        if (data == IntPtr.Zero) throw new InvalidOperationException("Cannot read embedded icon resource.");
        var actual = new byte[expected.Length];
        Marshal.Copy(data, actual, 0, actual.Length);
        for (int i = 0; i < actual.Length; i++)
            if (actual[i] != expected[i]) throw new InvalidOperationException("Embedded icon verification failed.");
    }

    public static void Apply(string executable, string source, string iconFile)
    {
        var existingIds = new HashSet<int>();
        List<Group> groups = ReadGroups(executable, existingIds);
        byte[][] images = CreateImages(source);
        int[] ids = new int[Sizes.Length];
        int candidate = 20000;
        for (int i = 0; i < ids.Length; i++)
        {
            while (existingIds.Contains(candidate)) candidate++;
            if (candidate > 65535) throw new InvalidOperationException("No unused icon resource IDs.");
            ids[i] = candidate++;
        }
        byte[] groupData = DirectoryBytes(images, ids, true);

        IntPtr update = BeginUpdateResource(executable, false);
        if (update == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot update executable resources");
        try
        {
            var languages = new HashSet<ushort>();
            foreach (Group group in groups)
            {
                IntPtr name = group.Pointer;
                try
                {
                    foreach (ushort language in group.Languages)
                    {
                        if (languages.Add(language))
                            for (int i = 0; i < ids.Length; i++)
                                WriteResource(update, IconType, new IntPtr(ids[i]), language, images[i]);
                        WriteResource(update, GroupIconType, name, language, groupData);
                    }
                }
                finally { group.Release(name); }
            }
        }
        catch { EndUpdateResource(update, true); throw; }
        if (!EndUpdateResource(update, false))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Cannot save executable icon resources");

        IntPtr module = OpenResources(executable);
        try
        {
            foreach (Group group in groups)
            {
                IntPtr name = group.Pointer;
                try
                {
                    foreach (ushort language in group.Languages)
                    {
                        VerifyResource(module, GroupIconType, name, language, groupData);
                        for (int i = 0; i < ids.Length; i++)
                            VerifyResource(module, IconType, new IntPtr(ids[i]), language, images[i]);
                    }
                }
                finally { group.Release(name); }
            }
        }
        finally { FreeLibrary(module); }
        File.WriteAllBytes(iconFile, DirectoryBytes(images, ids, false));
    }
}
