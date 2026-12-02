use crate::{
    characteristic_length, q4_physical_gradients, validate_q4_jacobian_domain,
    GAUSS_POINT, JACOBIAN_RELATIVE_TOLERANCE,
};

#[derive(Clone, Copy, Debug)]
pub(crate) struct Q4BbarGaussPoint {
    pub xi: f64,
    pub eta: f64,
    pub determinant: f64,
    /// B-bar matrix in engineering strain order [epsilon_x, epsilon_y, gamma_xy].
    pub b: [[f64; 8]; 3],
}

fn strain_displacement_matrix(gradients: &[[f64; 2]; 4]) -> [[f64; 8]; 3] {
    let mut b = [[0.0; 8]; 3];
    for node in 0..4 {
        let dx = gradients[node][0];
        let dy = gradients[node][1];
        b[0][2 * node] = dx;
        b[1][2 * node + 1] = dy;
        b[2][2 * node] = dy;
        b[2][2 * node + 1] = dx;
    }
    b
}

/// Return the four Q4 B-bar integration points. The element-average
/// volumetric strain operator is area-weighted with the same 2x2 Gauss rule.
pub(crate) fn q4_plane_strain_bbar_points(
    nodes: &[[f64; 2]; 4],
    determinant_tolerance: f64,
) -> Result<[Q4BbarGaussPoint; 4], String> {
    validate_q4_jacobian_domain(nodes, determinant_tolerance)?;
    let mut points = Vec::with_capacity(4);
    let mut average_volumetric_b = [0.0; 8];
    let mut area = 0.0;

    for xi in [-GAUSS_POINT, GAUSS_POINT] {
        for eta in [-GAUSS_POINT, GAUSS_POINT] {
            let (gradients, determinant) =
                q4_physical_gradients(nodes, xi, eta, determinant_tolerance)?;
            let b = strain_displacement_matrix(&gradients);
            for dof in 0..8 {
                average_volumetric_b[dof] += (b[0][dof] + b[1][dof]) * determinant;
            }
            area += determinant;
            points.push(Q4BbarGaussPoint { xi, eta, determinant, b });
        }
    }

    if !area.is_finite() || area <= 0.0 {
        return Err("Q4 B-bar integration produced a non-positive element area".to_string());
    }
    for value in &mut average_volumetric_b {
        *value /= area;
    }

    for point in &mut points {
        for dof in 0..8 {
            let correction = 0.5
                * (average_volumetric_b[dof] - point.b[0][dof] - point.b[1][dof]);
            point.b[0][dof] += correction;
            point.b[1][dof] += correction;
        }
    }

    points.try_into().map_err(|_| "Q4 B-bar expected exactly four Gauss points".to_string())
}

/// Standard plane-strain Q4 stiffness with the element-average B-bar
/// volumetric operator, mitigating volumetric locking.
pub fn q4_plane_strain_bbar_stiffness(
    nodes: [[f64; 2]; 4],
    youngs_modulus_pa: f64,
    poisson_ratio: f64,
    thickness_m: f64,
) -> Result<[[f64; 8]; 8], String> {
    if !youngs_modulus_pa.is_finite() || youngs_modulus_pa <= 0.0
        || !poisson_ratio.is_finite() || poisson_ratio <= -1.0 || poisson_ratio >= 0.5
        || !thickness_m.is_finite() || thickness_m <= 0.0
    {
        return Err("invalid plane-strain Q4 material parameters".to_string());
    }
    let length = characteristic_length(&nodes)?;
    let determinant_tolerance = JACOBIAN_RELATIVE_TOLERANCE * length * length;
    if !determinant_tolerance.is_finite() || determinant_tolerance <= 0.0 {
        return Err("unsupported plane-strain Q4 element scale".to_string());
    }
    let points = q4_plane_strain_bbar_points(&nodes, determinant_tolerance)?;

    let denominator = (1.0 + poisson_ratio) * (1.0 - 2.0 * poisson_ratio);
    let scale = youngs_modulus_pa / denominator;
    let d = [
        [scale * (1.0 - poisson_ratio), scale * poisson_ratio, 0.0],
        [scale * poisson_ratio, scale * (1.0 - poisson_ratio), 0.0],
        [0.0, 0.0, scale * (1.0 - 2.0 * poisson_ratio) * 0.5],
    ];

    let mut stiffness = [[0.0; 8]; 8];
    for point in points {
        for row in 0..8 {
            for column in 0..8 {
                let mut value = 0.0;
                for strain_row in 0..3 {
                    for strain_column in 0..3 {
                        value += point.b[strain_row][row]
                            * d[strain_row][strain_column]
                            * point.b[strain_column][column];
                    }
                }
                stiffness[row][column] += value * point.determinant * thickness_m;
            }
        }
    }

    if stiffness.iter().flatten().any(|value| !value.is_finite()) {
        return Err("plane-strain Q4 B-bar stiffness contains a non-finite value".to_string());
    }
    Ok(stiffness)
}

#[cfg(test)]
mod tests {
    use super::{q4_plane_strain_bbar_points, q4_plane_strain_bbar_stiffness};
    use crate::{
        characteristic_length, q4_physical_gradients, GAUSS_POINT,
        JACOBIAN_RELATIVE_TOLERANCE,
    };

    fn unit_square() -> [[f64; 2]; 4] {
        [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]]
    }

    // Independent test-only Jacobi diagonalization. This does not reuse the
    // production sparse LLT factorization or the projected Cholesky rank test.
    fn symmetric_eigenvalues_8(mut matrix: [[f64; 8]; 8]) -> [f64; 8] {
        let scale = matrix.iter().flatten().map(|value| value.abs()).fold(1.0, f64::max);
        for _ in 0..4096 {
            let mut p = 0;
            let mut q = 1;
            let mut largest = 0.0_f64;
            for row in 0..8 {
                for column in (row + 1)..8 {
                    let candidate = matrix[row][column].abs();
                    if candidate > largest {
                        largest = candidate;
                        p = row;
                        q = column;
                    }
                }
            }
            if largest <= 1.0e-14 * scale {
                break;
            }

            let app = matrix[p][p];
            let aqq = matrix[q][q];
            let apq = matrix[p][q];
            let tau = (aqq - app) / (2.0 * apq);
            let t = if tau >= 0.0 {
                1.0 / (tau + tau.hypot(1.0))
            } else {
                -1.0 / (-tau + tau.hypot(1.0))
            };
            let cosine = 1.0 / (1.0 + t * t).sqrt();
            let sine = t * cosine;

            for index in 0..8 {
                if index == p || index == q {
                    continue;
                }
                let aip = matrix[index][p];
                let aiq = matrix[index][q];
                matrix[index][p] = cosine * aip - sine * aiq;
                matrix[p][index] = matrix[index][p];
                matrix[index][q] = sine * aip + cosine * aiq;
                matrix[q][index] = matrix[index][q];
            }
            matrix[p][p] = app - t * apq;
            matrix[q][q] = aqq + t * apq;
            matrix[p][q] = 0.0;
            matrix[q][p] = 0.0;
        }

        let mut eigenvalues = [0.0; 8];
        for index in 0..8 {
            eigenvalues[index] = matrix[index][index];
        }
        eigenvalues.sort_by(f64::total_cmp);
        eigenvalues
    }

    #[test]
    fn plane_strain_bbar_stiffness_is_symmetric_and_has_three_rigid_modes() {
        let stiffness = q4_plane_strain_bbar_stiffness(unit_square(), 210.0e9, 0.3, 0.01).unwrap();
        let scale = stiffness.iter().flatten().map(|value| value.abs()).fold(1.0, f64::max);
        for row in 0..8 {
            for column in 0..8 {
                assert!((stiffness[row][column] - stiffness[column][row]).abs() <= 1.0e-12 * scale);
            }
        }
        let modes = [
            [1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
            [0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0],
            [0.0, 0.0, 0.0, 1.0, -1.0, 1.0, -1.0, 0.0],
        ];
        for mode in modes {
            let energy = 0.5 * (0..8).map(|row| {
                (0..8).map(|column| mode[row] * stiffness[row][column] * mode[column]).sum::<f64>()
            }).sum::<f64>();
            let norm = mode.iter().map(|value| value * value).sum::<f64>();
            assert!(energy.abs() <= 1.0e-12 * scale * norm);
        }
    }

    fn assert_exactly_three_rigid_modes_and_no_hourglass_modes(
        stiffness: &[[f64; 8]; 8],
        nodes: &[[f64; 2]; 4],
    ) {
        // Build an orthonormal basis for the three rigid-body modes.
        let cx = nodes.iter().map(|p| p[0]).sum::<f64>() / 4.0;
        let cy = nodes.iter().map(|p| p[1]).sum::<f64>() / 4.0;
        let mut rigid = [
            [1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0],
            [0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0],
            [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        ];
        for node in 0..4 {
            rigid[2][2 * node] = -(nodes[node][1] - cy);
            rigid[2][2 * node + 1] = nodes[node][0] - cx;
        }
        let dot = |a: &[f64; 8], b: &[f64; 8]| {
            (0..8).map(|i| a[i] * b[i]).sum::<f64>()
        };
        for i in 0..3 {
            for j in 0..i {
                let projection = dot(&rigid[i], &rigid[j]);
                for k in 0..8 {
                    rigid[i][k] -= projection * rigid[j][k];
                }
            }
            let norm = dot(&rigid[i], &rigid[i]).sqrt();
            assert!(norm > 1.0e-12, "rigid-body basis unexpectedly lost rank");
            for value in &mut rigid[i] { *value /= norm; }
        }

        // Complete the rigid subspace to an orthonormal 8D basis. The
        // remaining five directions must have strictly positive energy.
        let mut deformational: Vec<[f64; 8]> = Vec::new();
        for axis in 0..8 {
            let mut candidate = [0.0; 8];
            candidate[axis] = 1.0;
            for mode in &rigid {
                let projection = dot(&candidate, mode);
                for k in 0..8 { candidate[k] -= projection * mode[k]; }
            }
            for mode in &deformational {
                let projection = dot(&candidate, mode);
                for k in 0..8 { candidate[k] -= projection * mode[k]; }
            }
            let norm = dot(&candidate, &candidate).sqrt();
            if norm > 1.0e-10 {
                for value in &mut candidate { *value /= norm; }
                deformational.push(candidate);
            }
        }
        assert_eq!(deformational.len(), 5, "Q4 must have five deformational modes");

        let scale = stiffness.iter().flatten().map(|v| v.abs()).fold(1.0_f64, f64::max);

        // Independently inspect the complete 8x8 spectrum: exactly three
        // near-zero rigid-body eigenvalues and five positive deformational modes.
        let eigenvalues = symmetric_eigenvalues_8(*stiffness);
        let eigen_scale = eigenvalues.iter().map(|value| value.abs()).fold(1.0_f64, f64::max);
        let eigen_tolerance = 1.0e-8 * eigen_scale;
        assert!(eigenvalues[..3].iter().all(|value| value.abs() <= eigen_tolerance),
            "expected three rigid-body eigenvalues, got {eigenvalues:?}");
        assert!(eigenvalues[3..].iter().all(|value| *value > eigen_tolerance),
            "expected five positive deformational eigenvalues, got {eigenvalues:?}");

        let mut reduced = [[0.0; 5]; 5];
        for i in 0..5 {
            for j in 0..5 {
                for row in 0..8 {
                    for column in 0..8 {
                        reduced[i][j] += deformational[i][row]
                            * stiffness[row][column]
                            * deformational[j][column];
                    }
                }
            }
        }
        // Cholesky pivots of the projected 5x5 stiffness must be positive;
        // this rules out additional zero-energy/hourglass modes.
        let mut lower = [[0.0; 5]; 5];
        for i in 0..5 {
            for j in 0..=i {
                let mut value = reduced[i][j];
                for k in 0..j { value -= lower[i][k] * lower[j][k]; }
                if i == j {
                    assert!(value > 1.0e-12 * scale,
                        "unexpected non-positive deformational pivot {i}: {value}");
                    lower[i][j] = value.sqrt();
                } else {
                    lower[i][j] = value / lower[j][j];
                }
            }
        }
    }

    #[test]
    fn plane_strain_bbar_has_exactly_three_rigid_modes_without_hourglass_modes_across_geometry_and_nu_sweep() {
        let geometries = [
            unit_square(),
            [[0.0, 0.0], [1.4, 0.1], [1.2, 1.1], [-0.1, 0.9]],
            [[0.0, 0.0], [1.8, 0.0], [1.25, 1.0], [-0.15, 0.85]],
            [[0.0, 0.0], [2.5, 0.2], [1.2, 1.0], [-0.4, 0.7]],
            [[0.0, 0.0], [3.0, 0.0], [2.8, 0.5], [-0.2, 1.0]],
        ];
        // Include a near-incompressible material point without reaching the
        // singular constitutive limit nu = 0.5.
        for poisson_ratio in [0.3, 0.45, 0.49, 0.499] {
            for nodes in geometries {
                let stiffness = q4_plane_strain_bbar_stiffness(
                    nodes, 210.0e9, poisson_ratio, 0.01
                ).unwrap();
                assert_exactly_three_rigid_modes_and_no_hourglass_modes(&stiffness, &nodes);
            }
        }
    }

    #[test]
    fn plane_strain_bbar_preserves_affine_constant_strain() {
        let nodes = unit_square();
        let length = characteristic_length(&nodes).unwrap();
        let points = q4_plane_strain_bbar_points(
            &nodes, JACOBIAN_RELATIVE_TOLERANCE * length * length
        ).unwrap();
        let displacement = [
            0.0, 0.0,
            0.01, -0.03,
            0.03, 0.01,
            0.02, 0.04,
        ];
        for point in points {
            let strain = std::array::from_fn::<_, 3, _>(|row| {
                (0..8).map(|column| point.b[row][column] * displacement[column]).sum::<f64>()
            });
            assert!((strain[0] - 0.01).abs() < 1.0e-13);
            assert!((strain[1] - 0.04).abs() < 1.0e-13);
            assert!((strain[2] + 0.01).abs() < 1.0e-13);
        }
    }

    #[test]
    fn plane_strain_bbar_uses_identical_element_average_volumetric_operator_at_all_points() {
        let nodes = unit_square();
        let length = characteristic_length(&nodes).unwrap();
        let points = q4_plane_strain_bbar_points(
            &nodes, JACOBIAN_RELATIVE_TOLERANCE * length * length
        ).unwrap();
        for dof in 0..8 {
            let average = points.iter().map(|point| {
                (point.b[0][dof] + point.b[1][dof]) * point.determinant
            }).sum::<f64>() / points.iter().map(|point| point.determinant).sum::<f64>();
            for point in points {
                assert!((point.b[0][dof] + point.b[1][dof] - average).abs() < 1.0e-12);
            }
        }
    }

    #[test]
    fn plane_strain_bbar_rejects_corner_jacobian_inversion_missed_by_gauss_points() {
        // This valid-looking concave/folded mapping has positive det(J) at all
        // four 2x2 Gauss points but a negative determinant at reference corner
        // (xi, eta) = (1, -1). Gauss-only validation would accept it.
        let nodes = [
            [0.0, 0.0],
            [1.0, 0.0],
            [1.3048715184832802, -0.04915364659728175],
            [0.0, 1.0],
        ];
        let length = characteristic_length(&nodes).unwrap();
        let tolerance = JACOBIAN_RELATIVE_TOLERANCE * length * length;
        for xi in [-GAUSS_POINT, GAUSS_POINT] {
            for eta in [-GAUSS_POINT, GAUSS_POINT] {
                q4_physical_gradients(&nodes, xi, eta, tolerance)
                    .expect("all Gauss points in this regression geometry are positive");
            }
        }
        assert!(q4_plane_strain_bbar_points(&nodes, tolerance).is_err());
        assert!(q4_plane_strain_bbar_stiffness(nodes, 210.0e9, 0.3, 0.01).is_err());
    }

    #[test]
    fn plane_strain_bbar_rejects_invalid_material_and_folded_geometry() {
        let nodes = unit_square();
        assert!(q4_plane_strain_bbar_stiffness(nodes, 0.0, 0.3, 0.01).is_err());
        assert!(q4_plane_strain_bbar_stiffness(nodes, 210.0e9, 0.5, 0.01).is_err());
        assert!(q4_plane_strain_bbar_stiffness(nodes, 210.0e9, 0.3, 0.0).is_err());
        let folded = [[0.0, 0.0], [1.0, 1.0], [1.0, 0.0], [0.0, 1.0]];
        assert!(q4_plane_strain_bbar_stiffness(folded, 210.0e9, 0.3, 0.01).is_err());
    }
}
