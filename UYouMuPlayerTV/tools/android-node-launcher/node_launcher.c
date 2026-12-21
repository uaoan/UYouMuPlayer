// Minimal Android launcher for the publisher's libnode.so shared runtime (TV edition).
// Based on the supplied launcher: a PIE executable that dlopens libnode.so and calls node::Start(argc, argv).
//
// TV fix: libnode.so depends on libc++_shared.so. When the libraries live in the APK's nativeLibraryDir
// (/data/app/.../lib/<abi>/), the raw executable runs in the linker's "default" namespace, which does not
// search that directory for DT_NEEDED sonames (LD_LIBRARY_PATH does not help on Android 10+). So we preload
// sibling C++ runtime libraries (libc++_shared.so) by absolute path with RTLD_GLOBAL before loading libnode.so.
#include <dlfcn.h>
#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef int (*node_start_fn)(int, char **);

static void dir_of_path(const char *file, char *out, size_t size) {
    out[0] = '\0';
    if (file == NULL || file[0] != '/') return;
    if (strlen(file) + 1 > size) return;
    strcpy(out, file);
    char *slash = strrchr(out, '/');
    if (slash == NULL || slash == out) { out[0] = '\0'; return; }
    *slash = '\0';
}

// Preload C++ runtime companions that sit next to libnode.so, so that libnode's DT_NEEDED resolves
// to the already-loaded library even when its directory is not part of the linker namespace.
static void preload_companions(const char *libpath) {
    char dir[4200];
    dir_of_path(libpath, dir, sizeof(dir));
    if (dir[0] == '\0') return;
    DIR *d = opendir(dir);
    if (d == NULL) return;
    struct dirent *e;
    while ((e = readdir(d)) != NULL) {
        const char *name = e->d_name;
        int is_companion = (strncmp(name, "libc++_shared", 13) == 0 || strncmp(name, "libc++_", 7) == 0)
            && strstr(name, ".so") != NULL && strcmp(name, "libnode.so") != 0;
        if (!is_companion) continue;
        char full[4300];
        if (strlen(dir) + strlen(name) + 2 > sizeof(full)) continue;
        snprintf(full, sizeof(full), "%s/%s", dir, name);
        void *h = dlopen(full, RTLD_NOW | RTLD_GLOBAL);
        if (h == NULL) fprintf(stderr, "logvar-node: preload %s failed: %s\n", full, dlerror());
    }
    closedir(d);
}

static int try_start(const char *path, int argc, char **argv) {
    preload_companions(path);
    void *handle = dlopen(path, RTLD_NOW | RTLD_GLOBAL);
    if (handle == NULL) {
        fprintf(stderr, "logvar-node: dlopen %s failed: %s\n", path, dlerror());
        return 0;
    }
    node_start_fn start = (node_start_fn)dlsym(handle, "_ZN4node5StartEiPPc");
    if (start == NULL) {
        fprintf(stderr, "logvar-node: node::Start missing in %s\n", path);
        return 0;
    }
    return start(argc, argv);
}

static int dir_of(const char *from, char *out, size_t size, const char *name) {
    if (from == NULL || from[0] != '/') return 0;
    if (strlen(from) + 1 > size) return 0;
    strcpy(out, from);
    char *slash = strrchr(out, '/');
    if (slash == NULL) return 0;
    *slash = '\0';
    if (strlen(out) + strlen(name) + 2 > size) return 0;
    strcat(out, "/");
    strcat(out, name);
    return 1;
}

int main(int argc, char **argv) {
    char path[4300];

    // 1. explicit override from the host app
    const char *override_path = getenv("LOGVAR_NODE_LIB");
    if (override_path != NULL && override_path[0] == '/') {
        int r = try_start(override_path, argc, argv);
        if (r) return r;
    }

    // 2. sibling of the real executable (/proc/self/exe resolves to the linker when
    //    the binary was started through /system/bin/linker64)
    char exe[4096];
    ssize_t n = readlink("/proc/self/exe", exe, sizeof(exe) - 1);
    if (n > 0) {
        exe[n] = '\0';
        if (dir_of(exe, path, sizeof(path), "libnode.so")) {
            int r = try_start(path, argc, argv);
            if (r) return r;
        }
    }

    // 3. sibling of argv[0]
    if (argc > 0 && dir_of(argv[0], path, sizeof(path), "libnode.so")) {
        int r = try_start(path, argc, argv);
        if (r) return r;
    }

    // 4. plain soname lookup
    int r = try_start("libnode.so", argc, argv);
    if (r) return r;

    fprintf(stderr, "logvar-node: unable to locate a usable libnode.so\n");
    return 127;
}