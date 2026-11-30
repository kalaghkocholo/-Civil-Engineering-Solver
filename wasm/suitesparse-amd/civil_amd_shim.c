#include <stdint.h>
#include "SuiteSparse_config.h"
#include "amd.h"

#if AMD_MAIN_VERSION != 3 || AMD_SUB_VERSION != 3 || AMD_SUBSUB_VERSION != 4
#error "Civil requires SuiteSparse AMD 3.3.4"
#endif

#if SUITESPARSE_MAIN_VERSION != 7 || SUITESPARSE_SUB_VERSION != 14 || SUITESPARSE_SUBSUB_VERSION != 1
#error "Civil requires the pinned SuiteSparse_config 7.14.1 API"
#endif

int civil_amd_version(void) {
    return AMD_MAIN_VERSION * 10000 + AMD_SUB_VERSION * 100 + AMD_SUBSUB_VERSION;
}

/* Caller owns all buffers. ai must be non-NULL even when Ap[n] == 0. */
int civil_amd_order(int32_t n, const int32_t *ap, const int32_t *ai,
                    int32_t *permutation, double *info) {
    if (n <= 0 || ap == 0 || ai == 0 || permutation == 0 || info == 0)
        return AMD_INVALID;
    if (ap[0] != 0 || ap[n] < 0) return AMD_INVALID;

    const int32_t nz = ap[n];
    int32_t previous = 0;
    for (int32_t j = 0; j < n; ++j) {
        const int32_t next = ap[j + 1];
        if (next < previous || next > nz) return AMD_INVALID;
        previous = next;
    }
    if (previous != nz) return AMD_INVALID;
    for (int32_t k = 0; k < nz; ++k)
        if (ai[k] < 0 || ai[k] >= n) return AMD_INVALID;

    double control[AMD_CONTROL];
    amd_defaults(control);
    return amd_order(n, ap, ai, permutation, control, info);
}
