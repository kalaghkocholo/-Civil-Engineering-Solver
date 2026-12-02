use faer::linalg::solvers::Solve;
use faer::sparse::linalg::solvers::{Llt, SymbolicLlt};
use faer::sparse::{SparseColMat, Triplet};
use faer::{Mat, Side};
use wasm_bindgen::prelude::*;

const GAUSS_POINT: f64 = 0.57735026918962576451;
const JACOBIAN_RELATIVE_TOLERANCE: f64 = 1.0e-12;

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
pub fn q4_shape_functions(xi: f64, eta: f64) -> [f64; 4] {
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

fn characteristic_length(nodes: &[[f64; 2]; 4]) -> Result<f64, String> {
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
fn q4_physical_gradients(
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

    // For a bilinear Q4 map det(J) is affine over the reference square.
    // Check all corners to reject folded/degenerate geometry, then check all
    // integration points before assembling the stiffness matrix.
    let geometry_samples = [
        (-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0),
        (-GAUSS_POINT, -GAUSS_POINT), (GAUSS_POINT, -GAUSS_POINT),
        (GAUSS_POINT, GAUSS_POINT), (-GAUSS_POINT, GAUSS_POINT),
    ];
    for (xi, eta) in geometry_samples {
        q4_physical_gradients(&nodes, xi, eta, determinant_tolerance)?;
    }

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
        q4_shape_derivatives, q4_shape_functions, solve_spd_probe,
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
}
