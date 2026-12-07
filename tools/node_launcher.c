// Minimal Android launcher for the publisher's libnode.so shared runtime.
// The dependency archive ships Node as a shared object (ET_DYN, entry 0, no PT_INTERP),
// which Android cannot exec directly. This launcher is a real PIE executable that
// dlopens the sibling libnode.so and calls node::Start(argc, argv).
//
// It may be started two ways:
//   1. executed directly  -> /proc/self/exe is this launcher
//   2. via /system/bin/linker64 <launcher> ...  -> /proc/self/exe is the linker
// The second form is required on Android 10+ when the files live in the app's
// writable data dir, so the library path is resolved from several sources.
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef int (*node_start_fn)(int, char **);

static int try_start(const char *path, int argc, char **argv) {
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

    // 4. plain soname lookup (LD_LIBRARY_PATH from the host app)
    int r = try_start("libnode.so", argc, argv);
    if (r) return r;

    fprintf(stderr, "logvar-node: unable to locate a usable libnode.so\n");
    return 127;
}
