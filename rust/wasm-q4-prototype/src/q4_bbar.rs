use crate::{
    characteristic_length, q4_physical_gradients, GAUSS_POINT,
    JACOBIAN_RELATIVE_TOLERANCE,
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
    use crate::{characteristic_length, JACOBIAN_RELATIVE_TOLERANCE};

    fn unit_square() -> [[f64; 2]; 4] {
        [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]]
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
            assert!((strain[2] + 0.02).abs() < 1.0e-13);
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
    fn plane_strain_bbar_rejects_invalid_material_and_folded_geometry() {
        let nodes = unit_square();
        assert!(q4_plane_strain_bbar_stiffness(nodes, 0.0, 0.3, 0.01).is_err());
        assert!(q4_plane_strain_bbar_stiffness(nodes, 210.0e9, 0.5, 0.01).is_err());
        assert!(q4_plane_strain_bbar_stiffness(nodes, 210.0e9, 0.3, 0.0).is_err());
        let folded = [[0.0, 0.0], [1.0, 1.0], [1.0, 0.0], [0.0, 1.0]];
        assert!(q4_plane_strain_bbar_stiffness(folded, 210.0e9, 0.3, 0.01).is_err());
    }
}
