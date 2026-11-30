#include <stdint.h>
#include <stdio.h>
#include "amd.h"
#include <stdlib.h>
int civil_amd_version(void);
int civil_amd_order(int32_t, const int32_t *, const int32_t *, int32_t *, double *);

static int valid_permutation(const int32_t *p, int32_t n) {
    unsigned char *seen = calloc((size_t)n, 1);
    if (!seen) return 0;
    for (int32_t i = 0; i < n; ++i) {
        if (p[i] < 0 || p[i] >= n || seen[p[i]]) { free(seen); return 0; }
        seen[p[i]] = 1;
    }
    free(seen);
    return 1;
}
int main(void) {
    const int32_t n = 4;
    const int32_t ap[] = {0, 1, 3, 5, 6};
    const int32_t ai[] = {1, 0, 2, 1, 3, 2};
    const int32_t bad_ap[] = {1, 1, 3, 5, 6};
    const int32_t nonmonotone_ap[] = {0, 2, 1, 5, 6};
    const int32_t bad_ai[] = {4, 0, 2, 1, 3, 2};
    const int32_t bad_sym_ap[] = {0, 1, 1};
    const int32_t bad_sym_ai[] = {1};
    int32_t p[4] = {-1, -1, -1, -1};
    double info[20] = {0};
    if (civil_amd_version() != 30304) return 1;
    int status = civil_amd_order(n, ap, ai, p, info);
    if (status != AMD_OK || !valid_permutation(p, n)) return 2;
    if (info[1] != 4 || info[2] != 6 || info[3] != 1) return 3;
    if (civil_amd_order(n, bad_ap, ai, p, info) != AMD_INVALID) return 4;
    if (civil_amd_order(n, nonmonotone_ap, ai, p, info) != AMD_INVALID) return 5;
    if (civil_amd_order(n, ap, bad_ai, p, info) != AMD_INVALID) return 6;
    if (civil_amd_order(2, bad_sym_ap, bad_sym_ai, p, info) != AMD_INVALID) return 6;
    puts("CIVIL_SUITE_SPARSE_AMD_NATIVE_SMOKE_OK version=3.3.4");
    return 0;
}
