use faer::linalg::solvers::Solve;
use faer::sparse::linalg::solvers::{Llt, SymbolicLlt};
use faer::sparse::{SparseColMat, Triplet};
use faer::{Mat, Side};
use wasm_bindgen::prelude::*;

#[cfg(test)]
pub(crate) mod test_allocation_audit {
    use std::alloc::{GlobalAlloc, Layout, System};
    use std::cell::Cell;

    thread_local! {
        static TRACKING: Cell<bool> = const { Cell::new(false) };
        static LIVE_BYTES: Cell<usize> = const { Cell::new(0) };
        static PEAK_BYTES: Cell<usize> = const { Cell::new(0) };
    }

    struct TrackingAllocator;

    unsafe impl GlobalAlloc for TrackingAllocator {
        unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
            let ptr = unsafe { System.alloc(layout) };
            if !ptr.is_null() {
                let _ = TRACKING.try_with(|tracking| {
                    if tracking.get() {
                        let _ = LIVE_BYTES.try_with(|bytes| {
                            let next = bytes.get().saturating_add(layout.size());
                            bytes.set(next);
                            let _ = PEAK_BYTES.try_with(|peak| peak.set(peak.get().max(next)));
                        });
                    }
                });
            }
            ptr
        }

        unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
            let _ = TRACKING.try_with(|tracking| {
                if tracking.get() {
                    let _ = LIVE_BYTES.try_with(|bytes| {
                        bytes.set(bytes.get().saturating_sub(layout.size()));
                    });
                }
            });
            unsafe { System.dealloc(ptr, layout) };
        }

        unsafe fn realloc(&self, ptr: *mut u8, old: Layout, new_size: usize) -> *mut u8 {
            let new_ptr = unsafe { System.realloc(ptr, old, new_size) };
            if !new_ptr.is_null() {
                let _ = TRACKING.try_with(|tracking| {
                    if tracking.get() {
                        let _ = LIVE_BYTES.try_with(|bytes| {
                            let next = if new_size >= old.size() {
                                bytes.get().saturating_add(new_size - old.size())
                            } else {
                                bytes.get().saturating_sub(old.size() - new_size)
                            };
                            bytes.set(next);
                            let _ = PEAK_BYTES.try_with(|peak| peak.set(peak.get().max(next)));
                        });
                    }
                });
            }
            new_ptr
        }
    }

    #[global_allocator]
    static ALLOCATOR: TrackingAllocator = TrackingAllocator;

    pub(crate) fn measure<T>(operation: impl FnOnce() -> T) -> (T, usize, usize) {
        TRACKING.with(|tracking| tracking.set(false));
        LIVE_BYTES.with(|bytes| bytes.set(0));
        PEAK_BYTES.with(|bytes| bytes.set(0));
        TRACKING.with(|tracking| tracking.set(true));
        let result = operation();
        let live_bytes = LIVE_BYTES.with(Cell::get);
        let peak_bytes = PEAK_BYTES.with(Cell::get);
        TRACKING.with(|tracking| tracking.set(false));
        (result, live_bytes, peak_bytes)
    }
}

pub mod q4_global;
pub mod q4_bbar;
pub mod contract;
pub use q4_global::*;

pub(crate) const GAUSS_POINT: f64 = 0.57735026918962576451;
pub(crate) const JACOBIAN_RELATIVE_TOLERANCE: f64 = 1.0e-12;

fn solve_spd_probe() -> Result<Vec<f64>, String> {
    // Symmetric positive-definite matrix:
    // [4 1] [x0] = [1]
    // [1 3] [x1]   [2]
    // Store only the upper triangle; Side::Upper declares self-adjoint storage.
    let matrix = SparseColMat::<usize, f64>::try_new_from_triplets(
        2,
        2,
        &[
            Triplet::new(0, 0, 4.0),
            Triplet::new(0, 1, 1.0),
            Triplet::new(1, 1, 3.0),
        ],
    )
    .map_err(|error| format!("sparse matrix construction failed: {error:?}"))?;

    let symbolic = SymbolicLlt::try_new(matrix.symbolic(), Side::Upper)
        .map_err(|error| format!("symbolic sparse LLT failed: {error:?}"))?;
    let factor = Llt::try_new_with_symbolic(symbolic, matrix.as_ref(), Side::Upper)
        .map_err(|error| format!("numeric sparse LLT failed: {error:?}"))?;

    let mut rhs = Mat::from_fn(2, 1, |row, _| if row == 0 { 1.0 } else { 2.0 });
    factor.solve_in_place(rhs.as_mut());

    let x0 = rhs[(0, 0)];
    let x1 = rhs[(1, 0)];
    let residual0 = 4.0 * x0 + x1 - 1.0;
    let residual1 = x0 + 3.0 * x1 - 2.0;
    let residual = (residual0 * residual0 + residual1 * residual1).sqrt();

    if !x0.is_finite() || !x1.is_finite() || !residual.is_finite() {
        return Err("sparse LLT returned a non-finite result".to_string());
    }

    Ok(vec![x0, x1, residual])
}

/// Bilinear Q4 shape functions in node order (bottom-left, bottom-right,
/// top-right, top-left) for a counter-clockwise reference element.
pub(crate) fn q4_shape_functions(xi: f64, eta: f64) -> [f64; 4] {
    [
        0.25 * (1.0 - xi) * (1.0 - eta),
        0.25 * (1.0 + xi) * (1.0 - eta),
        0.25 * (1.0 + xi) * (1.0 + eta),
        0.25 * (1.0 - xi) * (1.0 + eta),
    ]
}

/// Natural-coordinate derivatives [dN/dxi, dN/deta] for each Q4 node.
pub fn q4_shape_derivatives(xi: f64, eta: f64) -> [[f64; 2]; 4] {
    [
        [-0.25 * (1.0 - eta), -0.25 * (1.0 - xi)],
        [ 0.25 * (1.0 - eta), -0.25 * (1.0 + xi)],
        [ 0.25 * (1.0 + eta),  0.25 * (1.0 + xi)],
        [-0.25 * (1.0 + eta),  0.25 * (1.0 - xi)],
    ]
}

pub(crate) fn characteristic_length(nodes: &[[f64; 2]; 4]) -> Result<f64, String> {
    if nodes.iter().flatten().any(|value| !value.is_finite()) {
        return Err("Q4 coordinates must be finite.".to_string());
    }
    let mut length: f64 = 0.0;
    for i in 0..4 {
        for j in (i + 1)..4 {
            let dx = nodes[j][0] - nodes[i][0];
            let dy = nodes[j][1] - nodes[i][1];
            length = length.max(dx.hypot(dy));
        }
    }
    if !length.is_finite() || length <= 0.0 {
        return Err("Q4 element has zero characteristic length.".to_string());
    }
    Ok(length)
}

/// Return physical gradients [dN/dx, dN/dy] and det(J).
pub(crate) fn q4_physical_gradients(
    nodes: &[[f64; 2]; 4],
    xi: f64,
    eta: f64,
    determinant_tolerance: f64,
) -> Result<([[f64; 2]; 4], f64), String> {
    let natural = q4_shape_derivatives(xi, eta);
    let mut dx_dxi = 0.0;
    let mut dx_deta = 0.0;
    let mut dy_dxi = 0.0;
    let mut dy_deta = 0.0;

    for node in 0..4 {
        dx_dxi += natural[node][0] * nodes[node][0];
        dx_deta += natural[node][1] * nodes[node][0];
        dy_dxi += natural[node][0] * nodes[node][1];
        dy_deta += natural[node][1] * nodes[node][1];
    }

    let determinant = dx_dxi * dy_deta - dx_deta * dy_dxi;
    if !determinant.is_finite() || determinant <= determinant_tolerance {
        return Err(format!(
            "Q4 element has non-positive or near-singular Jacobian determinant at ({xi}, {eta})."
        ));
    }

    let mut physical = [[0.0; 2]; 4];
    for node in 0..4 {
        let d_n_dxi = natural[node][0];
        let d_n_deta = natural[node][1];
        physical[node][0] =
            (d_n_dxi * dy_deta - d_n_deta * dy_dxi) / determinant;
        physical[node][1] =
            (-d_n_dxi * dx_deta + d_n_deta * dx_dxi) / determinant;
    }
    Ok((physical, determinant))
}

/// Validate the full bilinear Q4 mapping domain, not only the quadrature points.
///
/// For a bilinear isoparametric Q4 map, det(J) is affine over the reference
/// square. Checking all four corners therefore catches a sign change/fold
/// that can be missed when all four 2x2 Gauss points happen to remain positive.
/// Gauss points are checked as well because they are the actual integration
/// locations and use the same scale-aware singularity tolerance.
pub(crate) fn validate_q4_jacobian_domain(
    nodes: &[[f64; 2]; 4],
    determinant_tolerance: f64,
) -> Result<(), String> {
    let samples = [
        (-1.0, -1.0),
        (1.0, -1.0),
        (1.0, 1.0),
        (-1.0, 1.0),
        (-GAUSS_POINT, -GAUSS_POINT),
        (GAUSS_POINT, -GAUSS_POINT),
        (GAUSS_POINT, GAUSS_POINT),
        (-GAUSS_POINT, GAUSS_POINT),
    ];
    for (xi, eta) in samples {
        q4_physical_gradients(nodes, xi, eta, determinant_tolerance)?;
    }
    Ok(())
}

/// Build the 8x8 Q4 plane-stress element stiffness matrix using 2x2 Gauss
/// integration. The element must be finite, counter-clockwise and non-degenerate.
pub fn q4_plane_stress_stiffness(
    nodes: [[f64; 2]; 4],
    youngs_modulus: f64,
    poisson_ratio: f64,
    thickness: f64,
) -> Result<[[f64; 8]; 8], String> {
    if !youngs_modulus.is_finite() || youngs_modulus <= 0.0 {
        return Err("Young's modulus must be finite and positive.".to_string());
    }
    if !poisson_ratio.is_finite() || poisson_ratio <= -1.0 || poisson_ratio >= 0.5 {
        return Err("Poisson ratio must satisfy -1 < nu < 0.5 for isotropic elasticity.".to_string());
    }
    if !thickness.is_finite() || thickness <= 0.0 {
        return Err("Element thickness must be finite and positive.".to_string());
    }

    let length = characteristic_length(&nodes)?;
    let determinant_tolerance = JACOBIAN_RELATIVE_TOLERANCE * length * length;
    if !determinant_tolerance.is_finite() || determinant_tolerance <= 0.0 {
        return Err("Q4 element scale is outside the supported numeric range.".to_string());
    }

    validate_q4_jacobian_domain(&nodes, determinant_tolerance)?;

    let constitutive_scale = youngs_modulus / (1.0 - poisson_ratio * poisson_ratio);
    let constitutive = [
        [constitutive_scale, constitutive_scale * poisson_ratio, 0.0],
        [constitutive_scale * poisson_ratio, constitutive_scale, 0.0],
        [0.0, 0.0, constitutive_scale * (1.0 - poisson_ratio) * 0.5],
    ];

    let mut stiffness = [[0.0; 8]; 8];
    for xi in [-GAUSS_POINT, GAUSS_POINT] {
        for eta in [-GAUSS_POINT, GAUSS_POINT] {
            let (gradients, determinant) =
                q4_physical_gradients(&nodes, xi, eta, determinant_tolerance)?;
            let mut b = [[0.0; 8]; 3];
            for node in 0..4 {
                let dx = gradients[node][0];
                let dy = gradients[node][1];
                let column = 2 * node;
                b[0][column] = dx;
                b[1][column + 1] = dy;
                b[2][column] = dy;
                b[2][column + 1] = dx;
            }

            for row in 0..8 {
                for column in 0..8 {
                    let mut contribution = 0.0;
                    for i in 0..3 {
                        for j in 0..3 {
                            contribution += b[i][row] * constitutive[i][j] * b[j][column];
                        }
                    }
                    stiffness[row][column] += contribution * determinant * thickness;
                }
            }
        }
    }

    if stiffness.iter().flatten().any(|value| !value.is_finite()) {
        return Err("Q4 stiffness matrix contains a non-finite value.".to_string());
    }
    Ok(stiffness)
}

/// Minimal ABI smoke endpoint. This is not a FEM solver or a production engine.
#[wasm_bindgen]
pub fn faer_sparse_spd_smoke() -> Result<Vec<f64>, JsValue> {
    solve_spd_probe().map_err(|message| JsValue::from_str(&message))
}

#[cfg(test)]
mod tests {
    use super::{
        characteristic_length, q4_physical_gradients, q4_plane_stress_stiffness,
        q4_shape_derivatives, q4_shape_functions, solve_spd_probe, GAUSS_POINT,
    };

    fn unit_square() -> [[f64; 2]; 4] {
        [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]]
    }

    #[test]
    fn sparse_llt_solves_a_small_spd_system() {
        let result = solve_spd_probe().expect("the SPD probe should factor and solve");
        assert_eq!(result.len(), 3);
        assert!((result[0] - 1.0 / 11.0).abs() < 1e-12);
        assert!((result[1] - 7.0 / 11.0).abs() < 1e-12);
        assert!(result[2] < 1e-12);
    }

    #[test]
    fn q4_shape_functions_partition_unity_and_derivatives_sum_to_zero() {
        let points = [
            (0.0, 0.0), (-1.0, -1.0), (1.0, -1.0), (1.0, 1.0),
            (-1.0, 1.0), (-0.37, 0.62), (0.5773502691896258, -0.5773502691896258),
        ];
        for (xi, eta) in points {
            let shape = q4_shape_functions(xi, eta);
            let derivatives = q4_shape_derivatives(xi, eta);
            assert!((shape.iter().sum::<f64>() - 1.0).abs() < 1e-14);
            assert!(derivatives.iter().map(|value| value[0]).sum::<f64>().abs() < 1e-14);
            assert!(derivatives.iter().map(|value| value[1]).sum::<f64>().abs() < 1e-14);
        }
    }

    #[test]
    fn q4_jacobian_maps_natural_gradients_to_physical_identity() {
        let nodes = unit_square();
        let length = characteristic_length(&nodes).unwrap();
        let (gradients, determinant) =
            q4_physical_gradients(&nodes, 0.0, 0.0, 1.0e-12 * length * length).unwrap();
        assert!((determinant - 0.25).abs() < 1e-14);
        let sum_dx = gradients.iter().map(|value| value[0]).sum::<f64>();
        let sum_dy = gradients.iter().map(|value| value[1]).sum::<f64>();
        assert!(sum_dx.abs() < 1e-14);
        assert!(sum_dy.abs() < 1e-14);
        let x_dx = nodes.iter().zip(gradients.iter()).map(|(node, grad)| node[0] * grad[0]).sum::<f64>();
        let x_dy = nodes.iter().zip(gradients.iter()).map(|(node, grad)| node[0] * grad[1]).sum::<f64>();
        let y_dx = nodes.iter().zip(gradients.iter()).map(|(node, grad)| node[1] * grad[0]).sum::<f64>();
        let y_dy = nodes.iter().zip(gradients.iter()).map(|(node, grad)| node[1] * grad[1]).sum::<f64>();
        assert!((x_dx - 1.0).abs() < 1e-14);
        assert!(x_dy.abs() < 1e-14);
        assert!(y_dx.abs() < 1e-14);
        assert!((y_dy - 1.0).abs() < 1e-14);
    }

    #[test]
    fn q4_stiffness_is_symmetric_and_has_positive_energy_for_deformation() {
        let stiffness = q4_plane_stress_stiffness(unit_square(), 210.0e9, 0.3, 0.01)
            .expect("valid unit square should produce a stiffness matrix");
        let scale = stiffness.iter().flatten().map(|value| value.abs()).fold(0.0, f64::max);
        let mut asymmetry: f64 = 0.0;
        for row in 0..8 {
            for column in 0..8 {
                asymmetry = asymmetry.max((stiffness[row][column] - stiffness[column][row]).abs());
            }
        }
        assert!(asymmetry <= 1e-12 * scale);

        let displacement = [0.0, 0.0, 1.0e-3, 0.0, 1.4e-3, 0.8e-3, 0.0, 0.5e-3];
        let mut energy = 0.0;
        for row in 0..8 {
            for column in 0..8 {
                energy += 0.5 * displacement[row] * stiffness[row][column] * displacement[column];
            }
        }
        assert!(energy.is_finite() && energy > 0.0);
    }

    #[test]
    fn q4_affine_displacement_patch_recovers_constant_stress_and_reactions() {
        let width = 2.0;
        let height = 1.0;
        let thickness = 0.02;
        let youngs_modulus = 200.0e9;
        let poisson_ratio = 0.25;
        let nodes = [[0.0, 0.0], [width, 0.0], [width, height], [0.0, height]];

        // Prescribed affine displacement field: constant engineering strain.
        let exx = 2.0e-4;
        let eyy = -1.0e-4;
        let gamma_xy = 3.0e-4;
        let displacement = std::array::from_fn::<_, 8, _>(|dof| {
            let node = dof / 2;
            let x = nodes[node][0];
            let y = nodes[node][1];
            if dof % 2 == 0 {
                exx * x + 0.5 * gamma_xy * y
            } else {
                0.5 * gamma_xy * x + eyy * y
            }
        });

        let constitutive_scale = youngs_modulus / (1.0 - poisson_ratio * poisson_ratio);
        let stress = [
            constitutive_scale * (exx + poisson_ratio * eyy),
            constitutive_scale * (poisson_ratio * exx + eyy),
            constitutive_scale * (1.0 - poisson_ratio) * 0.5 * gamma_xy,
        ];

        // The affine field must produce the same constant strain/stress at all
        // four integration points, independent of the natural point location.
        for xi in [-GAUSS_POINT, GAUSS_POINT] {
            for eta in [-GAUSS_POINT, GAUSS_POINT] {
                let (gradients, _) =
                    q4_physical_gradients(&nodes, xi, eta, 1.0e-12 * width * width).unwrap();
                let mut strain = [0.0; 3];
                for node in 0..4 {
                    let dx = gradients[node][0];
                    let dy = gradients[node][1];
                    let ux = displacement[2 * node];
                    let uy = displacement[2 * node + 1];
                    strain[0] += dx * ux;
                    strain[1] += dy * uy;
                    strain[2] += dy * ux + dx * uy;
                }
                assert!((strain[0] - exx).abs() <= 1e-12 * exx.abs());
                assert!((strain[1] - eyy).abs() <= 1e-12 * eyy.abs());
                assert!((strain[2] - gamma_xy).abs() <= 1e-12 * gamma_xy.abs());
            }
        }

        // For a rectangular element under constant stress, the consistent
        // nodal internal forces have a closed-form integral of grad(N)^T sigma.
        let stiffness = q4_plane_stress_stiffness(
            nodes, youngs_modulus, poisson_ratio, thickness
        ).unwrap();
        let mut internal_force = [0.0; 8];
        for row in 0..8 {
            for column in 0..8 {
                internal_force[row] += stiffness[row][column] * displacement[column];
            }
        }
        let sx = stress[0];
        let sy = stress[1];
        let txy = stress[2];
        let expected_force = [
            -sx * height * 0.5 - txy * width * 0.5,
            -txy * height * 0.5 - sy * width * 0.5,
             sx * height * 0.5 - txy * width * 0.5,
             txy * height * 0.5 - sy * width * 0.5,
             sx * height * 0.5 + txy * width * 0.5,
             txy * height * 0.5 + sy * width * 0.5,
            -sx * height * 0.5 + txy * width * 0.5,
            -txy * height * 0.5 + sy * width * 0.5,
        ];
        let force_scale = expected_force.iter().map(|value| value.abs()).fold(1.0, f64::max);
        for dof in 0..8 {
            let expected = thickness * expected_force[dof];
            assert!((internal_force[dof] - expected).abs() <= 1e-11 * force_scale * thickness);
        }

        let resultant_x = internal_force.iter().step_by(2).sum::<f64>();
        let resultant_y = internal_force.iter().skip(1).step_by(2).sum::<f64>();
        assert!(resultant_x.abs() <= 1e-11 * force_scale * thickness);
        assert!(resultant_y.abs() <= 1e-11 * force_scale * thickness);
        let moment = nodes.iter().enumerate().map(|(node, point)| {
            point[0] * internal_force[2 * node + 1]
                - point[1] * internal_force[2 * node]
        }).sum::<f64>();
        assert!(moment.abs() <= 1e-11 * force_scale * thickness * width.max(height));
    }

    #[test]
    fn q4_stiffness_rejects_reversed_degenerate_and_folded_geometry() {
        let clockwise = [[0.0, 0.0], [0.0, 1.0], [1.0, 1.0], [1.0, 0.0]];
        let degenerate = [[0.0, 0.0], [1.0, 0.0], [2.0, 0.0], [0.0, 1.0]];
        let folded = [[0.0, 0.0], [1.0, 1.0], [1.0, 0.0], [0.0, 1.0]];
        for nodes in [clockwise, degenerate, folded] {
            assert!(q4_plane_stress_stiffness(nodes, 210.0e9, 0.3, 0.01).is_err());
        }
    }

    #[test]
    fn q4_stiffness_rejects_invalid_material_parameters() {
        let nodes = unit_square();
        assert!(q4_plane_stress_stiffness(nodes, 0.0, 0.3, 0.01).is_err());
        assert!(q4_plane_stress_stiffness(nodes, 210.0e9, 0.5, 0.01).is_err());
        assert!(q4_plane_stress_stiffness(nodes, 210.0e9, 0.3, 0.0).is_err());
    }
    #[test]
    fn q4_shape_functions_interpolate_nodal_values() {
        let natural_nodes = [
            (-1.0, -1.0),
            (1.0, -1.0),
            (1.0, 1.0),
            (-1.0, 1.0),
        ];
        for (node, (xi, eta)) in natural_nodes.into_iter().enumerate() {
            let shape = q4_shape_functions(xi, eta);
            for (index, value) in shape.into_iter().enumerate() {
                let expected = if index == node { 1.0 } else { 0.0 };
                assert!((value - expected).abs() < 1.0e-14);
            }
        }
    }

    #[test]
    fn q4_stiffness_has_three_rigid_body_modes() {
        let stiffness = q4_plane_stress_stiffness(unit_square(), 210.0e9, 0.3, 0.01).unwrap();
        let matrix_scale = stiffness
            .iter()
            .flatten()
            .map(|value| value.abs())
            .fold(0.0_f64, f64::max);
        let modes = [
            [1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
            [0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0],
            [0.0, 0.0, 0.0, 1.0, -1.0, 1.0, -1.0, 0.0],
        ];
        for mode in modes {
            let energy = 0.5
                * (0..8)
                    .map(|row| {
                        (0..8)
                            .map(|column| mode[row] * stiffness[row][column] * mode[column])
                            .sum::<f64>()
                    })
                    .sum::<f64>();
            let norm_squared = mode.iter().map(|value| value * value).sum::<f64>();
            let tolerance = 1.0e-12 * matrix_scale * norm_squared;
            assert!(
                energy.abs() <= tolerance,
                "rigid-body mode has nonzero strain energy {energy:e} (tol {tolerance:e})"
            );
        }
    }

    #[test]
    fn q4_unit_square_stiffness_matches_analytic_reference_row() {
        let stiffness = q4_plane_stress_stiffness(unit_square(), 210.0e9, 0.3, 0.01).unwrap();
        // Closed-form reference for a unit square with E=210 GPa, nu=0.3,
        // thickness=10 mm. The exact rational coefficients are scaled by 1e9.
        let expected: [f64; 8] = [
            27.0 / 26.0,
            3.0 / 8.0,
            -33.0 / 52.0,
            -3.0 / 104.0,
            -27.0 / 52.0,
            -3.0 / 8.0,
            3.0 / 26.0,
            3.0 / 104.0,
        ];
        for column in 0..8 {
            let reference = expected[column] * 1.0e9;
            let tolerance = 5.0e-13 * reference.abs().max(1.0);
            assert!(
                (stiffness[0][column] - reference).abs() <= tolerance,
                "K[0,{column}]={} differs from analytic reference {reference}",
                stiffness[0][column]
            );
        }
    }

}
