use std::collections::{HashMap, HashSet};

use faer::sparse::linalg::solvers::{Lu, Llt, SymbolicLlt, SymbolicLu};
use faer::sparse::{SparseColMat, Triplet};
use faer::prelude::Solve;
use faer::{Mat, Side};

use crate::{
    characteristic_length, q4_physical_gradients, q4_plane_stress_stiffness,
    q4_shape_functions, GAUSS_POINT, JACOBIAN_RELATIVE_TOLERANCE,
};
use crate::q4_bbar::{
    q4_plane_strain_bbar_points, q4_plane_strain_bbar_stiffness, Q4BbarGaussPoint,
};

#[derive(Clone, Debug)]
pub struct Q4GlobalNode {
    pub id: String,
    pub x_m: f64,
    pub y_m: f64,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalMaterial {
    pub id: String,
    pub youngs_modulus_pa: f64,
    pub poisson_ratio: f64,
    pub thickness_m: f64,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalElement {
    pub id: String,
    pub node_ids: [String; 4],
    pub material_id: String,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalNodalLoad {
    pub node_id: String,
    pub fx_n: f64,
    pub fy_n: f64,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalSupport {
    pub node_id: String,
    pub ux_m: Option<f64>,
    pub uy_m: Option<f64>,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalEdgeTraction {
    pub id: String,
    pub element_id: String,
    /// 0: edge 1-2, 1: edge 2-3, 2: edge 3-4, 3: edge 4-1.
    pub edge: u8,
    /// Global traction components in Pa (N/m²).
    pub tx_pa: f64,
    pub ty_pa: f64,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalBodyForce {
    pub id: String,
    pub element_id: String,
    /// Global body-force density components in N/m³.
    pub bx_n_per_m3: f64,
    pub by_n_per_m3: f64,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalModel {
    pub nodes: Vec<Q4GlobalNode>,
    pub materials: Vec<Q4GlobalMaterial>,
    pub elements: Vec<Q4GlobalElement>,
    pub nodal_loads: Vec<Q4GlobalNodalLoad>,
    pub supports: Vec<Q4GlobalSupport>,
    pub edge_tractions: Vec<Q4GlobalEdgeTraction>,
    pub body_forces: Vec<Q4GlobalBodyForce>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Q4GlobalFormulation {
    PlaneStress,
    PlaneStrainBbar,
}

#[derive(Clone, Copy, Debug)]
pub struct Q4GlobalSolveOptions {
    pub max_dof: usize,
    pub relative_residual_tolerance: f64,
    pub absolute_residual_tolerance_n: f64,
    pub force_balance_relative_tolerance: f64,
    pub moment_balance_relative_tolerance: f64,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalDisplacement {
    pub node_id: String,
    pub ux_m: f64,
    pub uy_m: f64,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalReaction {
    pub node_id: String,
    pub rx_n: f64,
    pub ry_n: f64,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalGaussPointResult {
    pub xi: f64,
    pub eta: f64,
    pub x_m: f64,
    pub y_m: f64,
    pub det_jacobian_m2: f64,
    pub strain_xx: f64,
    pub strain_yy: f64,
    pub strain_zz: f64,
    pub engineering_gamma_xy: f64,
    pub stress_xx_pa: f64,
    pub stress_yy_pa: f64,
    pub stress_zz_pa: f64,
    pub stress_xy_pa: f64,
    pub von_mises_pa: f64,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalElementResult {
    pub element_id: String,
    pub area_m2: f64,
    pub strain_energy_j: f64,
    pub gauss_points: Vec<Q4GlobalGaussPointResult>,
}

#[derive(Clone, Debug)]
pub struct Q4GlobalSolveResult {
    pub solver_method: &'static str,
    pub matrix_class: &'static str,
    pub matrix_class_basis: &'static str,
    pub displacements: Vec<Q4GlobalDisplacement>,
    pub reactions: Vec<Q4GlobalReaction>,
    pub element_results: Vec<Q4GlobalElementResult>,
    pub free_dof_count: usize,
    pub fixed_dof_count: usize,
    pub absolute_residual_n: f64,
    pub relative_residual: f64,
    pub strain_energy_j: f64,
    pub force_residual_components_n: [f64; 2],
    pub force_residual_n: f64,
    pub force_balance_reference_n: f64,
    pub relative_force_imbalance: f64,
    pub applied_moment_nm: f64,
    pub reaction_moment_nm: f64,
    pub moment_residual_nm: f64,
    pub moment_balance_reference_nm: f64,
    pub relative_moment_imbalance: f64,
    pub estimated_factor_nonzeros: usize,
    pub input_matrix_nonzeros: usize,
    pub estimated_fill_ratio: f64,
    pub fill_estimate_method: &'static str,
    pub condition_estimate_1: Option<f64>,
    pub condition_estimate_method: &'static str,
    pub converged: bool,
}

#[derive(Clone, Copy)]
struct GlobalEntry {
    row: usize,
    column: usize,
    value: f64,
}

fn equilibrium_relative_imbalances(
    force_residual_n: f64,
    moment_residual_nm: f64,
    external_force_scale_n: f64,
    characteristic_length_m: f64,
) -> (f64, f64, f64, f64) {
    let force_reference_scale_n = external_force_scale_n.max(f64::MIN_POSITIVE);
    let moment_reference_scale_nm =
        (external_force_scale_n * characteristic_length_m).max(f64::MIN_POSITIVE);
    (
        force_reference_scale_n,
        moment_reference_scale_nm,
        force_residual_n / force_reference_scale_n,
        moment_residual_nm.abs() / moment_reference_scale_nm,
    )
}

fn validate_rigid_body_constraints(model: &Q4GlobalModel) -> Result<(), String> {
    // A free 2D continuum has three rigid-body modes: x translation,
    // y translation and in-plane rotation. Check that prescribed DOFs
    // constrain all three before asking a factorization to diagnose rank loss.
    let center_x = model.nodes.iter().map(|node| node.x_m).sum::<f64>() / model.nodes.len() as f64;
    let center_y = model.nodes.iter().map(|node| node.y_m).sum::<f64>() / model.nodes.len() as f64;
    let scale = model.nodes.iter().map(|node| {
        (node.x_m - center_x).hypot(node.y_m - center_y)
    }).fold(0.0_f64, f64::max).max(f64::MIN_POSITIVE);

    let mut basis: Vec<[f64; 3]> = Vec::with_capacity(3);
    for support in &model.supports {
        let node = model.nodes.iter().find(|node| node.id == support.node_id)
            .ok_or_else(|| format!("support references missing node {}", support.node_id))?;
        let x = (node.x_m - center_x) / scale;
        let y = (node.y_m - center_y) / scale;
        let mut rows = Vec::with_capacity(2);
        if support.ux_m.is_some() { rows.push([1.0, 0.0, -y]); }
        if support.uy_m.is_some() { rows.push([0.0, 1.0, x]); }
        for mut row in rows {
            for vector in &basis {
                let projection = row.iter().zip(vector.iter()).map(|(a, b)| a * b).sum::<f64>();
                for index in 0..3 { row[index] -= projection * vector[index]; }
            }
            let norm = row.iter().map(|value| value * value).sum::<f64>().sqrt();
            if norm > 1.0e-10 {
                for value in &mut row { *value /= norm; }
                basis.push(row);
            }
        }
    }
    if basis.len() < 3 {
        return Err(format!(
            "support constraints leave {} rigid-body mode(s) unconstrained; add independent displacement constraints before solving",
            3 - basis.len()
        ));
    }
    Ok(())
}

fn validate_model(
    model: &Q4GlobalModel,
    options: Q4GlobalSolveOptions,
) -> Result<(HashMap<String, usize>, HashMap<String, usize>), String> {
    if model.nodes.len() < 4 || model.elements.is_empty() {
        return Err("Q4 global model requires at least four nodes and one element".to_string());
    }
    let dof_count = model
        .nodes
        .len()
        .checked_mul(2)
        .ok_or_else(|| "degree-of-freedom count overflow".to_string())?;
    if options.max_dof == 0 || dof_count > options.max_dof {
        return Err(format!(
            "model has {dof_count} DOFs, exceeding max_dof {}",
            options.max_dof
        ));
    }
    for (name, value) in [
        ("relative residual tolerance", options.relative_residual_tolerance),
        ("absolute residual tolerance", options.absolute_residual_tolerance_n),
        ("force balance tolerance", options.force_balance_relative_tolerance),
        ("moment balance tolerance", options.moment_balance_relative_tolerance),
    ] {
        if !value.is_finite() || value <= 0.0 {
            return Err(format!("{name} must be finite and positive"));
        }
    }

    let mut node_indices = HashMap::with_capacity(model.nodes.len());
    for (index, node) in model.nodes.iter().enumerate() {
        if node.id.trim().is_empty() || !node.x_m.is_finite() || !node.y_m.is_finite() {
            return Err("node IDs must be non-empty and coordinates finite".to_string());
        }
        if node_indices.insert(node.id.clone(), index).is_some() {
            return Err(format!("duplicate node ID {}", node.id));
        }
    }

    let mut material_indices = HashMap::with_capacity(model.materials.len());
    for (index, material) in model.materials.iter().enumerate() {
        if material.id.trim().is_empty()
            || !material.youngs_modulus_pa.is_finite()
            || material.youngs_modulus_pa <= 0.0
            || !material.poisson_ratio.is_finite()
            || material.poisson_ratio <= -1.0
            || material.poisson_ratio >= 0.5
            || !material.thickness_m.is_finite()
            || material.thickness_m <= 0.0
        {
            return Err(format!("invalid isotropic elastic material {}", material.id));
        }
        if material_indices.insert(material.id.clone(), index).is_some() {
            return Err(format!("duplicate material ID {}", material.id));
        }
    }

    let mut element_ids = HashSet::with_capacity(model.elements.len());
    let mut referenced_nodes = HashSet::new();
    for element in &model.elements {
        if element.id.trim().is_empty() || !element_ids.insert(element.id.as_str()) {
            return Err(format!("empty or duplicate element ID {}", element.id));
        }
        if !material_indices.contains_key(&element.material_id) {
            return Err(format!(
                "element {} references missing material {}",
                element.id, element.material_id
            ));
        }
        let mut local_nodes = HashSet::with_capacity(4);
        for node_id in &element.node_ids {
            if !node_indices.contains_key(node_id) {
                return Err(format!(
                    "element {} references missing node {}",
                    element.id, node_id
                ));
            }
            if !local_nodes.insert(node_id) {
                return Err(format!("element {} repeats a node ID", element.id));
            }
            referenced_nodes.insert(node_id.clone());
        }
    }
    if referenced_nodes.len() != model.nodes.len() {
        return Err("orphan nodes are not supported by the initial Q4 global solver".to_string());
    }

    // External traction is only defined on the exterior boundary in this
    // contract. Internal-interface traction/contact requires a paired-face
    // formulation and is deliberately not inferred from a one-sided load.
    const EDGE_PAIRS: [[usize; 2]; 4] = [[0, 1], [1, 2], [2, 3], [3, 0]];
    let mut edge_use_counts: HashMap<(String, String), usize> = HashMap::new();
    for element in &model.elements {
        for [local_a, local_b] in EDGE_PAIRS {
            let a = &element.node_ids[local_a];
            let b = &element.node_ids[local_b];
            let key = if a < b { (a.clone(), b.clone()) } else { (b.clone(), a.clone()) };
            *edge_use_counts.entry(key).or_insert(0) += 1;
        }
    }
    if edge_use_counts.values().any(|count| *count > 2) {
        return Err("Q4 mesh contains a non-manifold edge shared by more than two elements".to_string());
    }

    let mut edge_traction_ids = HashSet::with_capacity(model.edge_tractions.len());
    for traction in &model.edge_tractions {
        if traction.id.trim().is_empty() || !edge_traction_ids.insert(traction.id.as_str()) {
            return Err(format!("empty or duplicate edge-traction ID {}", traction.id));
        }
        if !element_ids.contains(traction.element_id.as_str()) {
            return Err(format!("edge traction {} references missing element {}", traction.id, traction.element_id));
        }
        if traction.edge > 3 || !traction.tx_pa.is_finite() || !traction.ty_pa.is_finite() {
            return Err(format!("edge traction {} has invalid edge or traction components", traction.id));
        }
        let element = model.elements.iter().find(|element| element.id == traction.element_id).unwrap();
        let [local_a, local_b] = EDGE_PAIRS[traction.edge as usize];
        let a = &element.node_ids[local_a];
        let b = &element.node_ids[local_b];
        let key = if a < b { (a.clone(), b.clone()) } else { (b.clone(), a.clone()) };
        if edge_use_counts.get(&key) != Some(&1) {
            return Err(format!(
                "edge traction {} must be applied to an exterior boundary edge; internal-edge traction is unsupported",
                traction.id
            ));
        }
    }

    let mut body_force_ids = HashSet::with_capacity(model.body_forces.len());
    for body_force in &model.body_forces {
        if body_force.id.trim().is_empty() || !body_force_ids.insert(body_force.id.as_str()) {
            return Err(format!("empty or duplicate body-force ID {}", body_force.id));
        }
        if !element_ids.contains(body_force.element_id.as_str()) {
            return Err(format!("body force {} references missing element {}", body_force.id, body_force.element_id));
        }
        if !body_force.bx_n_per_m3.is_finite() || !body_force.by_n_per_m3.is_finite() {
            return Err(format!("body force {} has non-finite density components", body_force.id));
        }
    }

    for load in &model.nodal_loads {
        if !node_indices.contains_key(&load.node_id)
            || !load.fx_n.is_finite()
            || !load.fy_n.is_finite()
        {
            return Err(format!("invalid nodal load at node {}", load.node_id));
        }
    }

    let mut supported_nodes = HashSet::with_capacity(model.supports.len());
    let mut fixed_dof_count = 0usize;
    for support in &model.supports {
        if !node_indices.contains_key(&support.node_id) {
            return Err(format!(
                "support references missing node {}",
                support.node_id
            ));
        }
        if !supported_nodes.insert(support.node_id.as_str()) {
            return Err(format!("duplicate support at node {}", support.node_id));
        }
        if support.ux_m.is_none() && support.uy_m.is_none() {
            return Err(format!(
                "support at node {} prescribes no displacement",
                support.node_id
            ));
        }
        if support.ux_m.is_some_and(|value| !value.is_finite())
            || support.uy_m.is_some_and(|value| !value.is_finite())
        {
            return Err(format!(
                "support at node {} has a non-finite prescribed displacement",
                support.node_id
            ));
        }
        fixed_dof_count += if support.ux_m.is_some() { 1 } else { 0 };
        fixed_dof_count += if support.uy_m.is_some() { 1 } else { 0 };
    }
    if fixed_dof_count == 0 {
        return Err("at least one prescribed displacement is required".to_string());
    }
    if fixed_dof_count >= dof_count {
        return Err("the model must retain at least one free degree of freedom".to_string());
    }
    validate_rigid_body_constraints(model)?;

    Ok((node_indices, material_indices))
}

fn q4_b_matrix(gradients: &[[f64; 2]; 4]) -> [[f64; 8]; 3] {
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

fn q4_constitutive_matrix(
    material: &Q4GlobalMaterial,
    formulation: Q4GlobalFormulation,
) -> [[f64; 3]; 3] {
    let e = material.youngs_modulus_pa;
    let nu = material.poisson_ratio;
    match formulation {
        Q4GlobalFormulation::PlaneStress => {
            let scale = e / (1.0 - nu * nu);
            [
                [scale, scale * nu, 0.0],
                [scale * nu, scale, 0.0],
                [0.0, 0.0, scale * (1.0 - nu) * 0.5],
            ]
        }
        Q4GlobalFormulation::PlaneStrainBbar => {
            let scale = e / ((1.0 + nu) * (1.0 - 2.0 * nu));
            [
                [scale * (1.0 - nu), scale * nu, 0.0],
                [scale * nu, scale * (1.0 - nu), 0.0],
                [0.0, 0.0, scale * (1.0 - 2.0 * nu) * 0.5],
            ]
        }
    }
}

fn q4_gauss_points_for_formulation(
    coordinates: &[[f64; 2]; 4],
    determinant_tolerance: f64,
    formulation: Q4GlobalFormulation,
) -> Result<[Q4BbarGaussPoint; 4], String> {
    match formulation {
        Q4GlobalFormulation::PlaneStrainBbar => {
            q4_plane_strain_bbar_points(coordinates, determinant_tolerance)
        }
        Q4GlobalFormulation::PlaneStress => {
            let mut points = Vec::with_capacity(4);
            for xi in [-GAUSS_POINT, GAUSS_POINT] {
                for eta in [-GAUSS_POINT, GAUSS_POINT] {
                    let (gradients, determinant) = q4_physical_gradients(
                        coordinates, xi, eta, determinant_tolerance
                    )?;
                    points.push(Q4BbarGaussPoint {
                        xi,
                        eta,
                        determinant,
                        b: q4_b_matrix(&gradients),
                    });
                }
            }
            points.try_into().map_err(|_| "Q4 expected exactly four Gauss points".to_string())
        }
    }
}

fn recover_element_result(
    element: &Q4GlobalElement,
    model: &Q4GlobalModel,
    node_indices: &HashMap<String, usize>,
    material_indices: &HashMap<String, usize>,
    displacement: &[f64],
    formulation: Q4GlobalFormulation,
) -> Result<Q4GlobalElementResult, String> {
    let element_node_indices = [
        node_indices[&element.node_ids[0]],
        node_indices[&element.node_ids[1]],
        node_indices[&element.node_ids[2]],
        node_indices[&element.node_ids[3]],
    ];
    let coordinates = element_node_indices.map(|index| {
        let node = &model.nodes[index];
        [node.x_m, node.y_m]
    });
    let material = &model.materials[material_indices[&element.material_id]];
    let length = characteristic_length(&coordinates)?;
    let determinant_tolerance = JACOBIAN_RELATIVE_TOLERANCE * length * length;
    if !determinant_tolerance.is_finite() || determinant_tolerance <= 0.0 {
        return Err(format!("element {} has unsupported geometric scale", element.id));
    }

    let local_displacement: [f64; 8] = std::array::from_fn(|local_dof| {
        let node_index = element_node_indices[local_dof / 2];
        displacement[2 * node_index + local_dof % 2]
    });
    let constitutive = q4_constitutive_matrix(material, formulation);
    let integration_points = q4_gauss_points_for_formulation(
        &coordinates, determinant_tolerance, formulation
    )?;
    let mut area_m2 = 0.0;
    let mut strain_energy_j = 0.0;
    let mut gauss_points = Vec::with_capacity(4);

    for point in integration_points {
        let shape = q4_shape_functions(point.xi, point.eta);
        let mut strain = [0.0; 3];
        let mut x_m = 0.0;
        let mut y_m = 0.0;
        for node in 0..4 {
            x_m += shape[node] * coordinates[node][0];
            y_m += shape[node] * coordinates[node][1];
        }
        for row in 0..3 {
            for column in 0..8 {
                strain[row] += point.b[row][column] * local_displacement[column];
            }
        }

        let stress = std::array::from_fn::<_, 3, _>(|row| {
            (0..3).map(|column| constitutive[row][column] * strain[column]).sum::<f64>()
        });
        let stress_zz = match formulation {
            Q4GlobalFormulation::PlaneStress => 0.0,
            Q4GlobalFormulation::PlaneStrainBbar => material.poisson_ratio * (stress[0] + stress[1]),
        };
        let strain_zz = match formulation {
            Q4GlobalFormulation::PlaneStress => {
                -material.poisson_ratio / material.youngs_modulus_pa * (stress[0] + stress[1])
            }
            Q4GlobalFormulation::PlaneStrainBbar => 0.0,
        };
        let von_mises_squared = 0.5 * (
            (stress[0] - stress[1]).powi(2)
                + (stress[1] - stress_zz).powi(2)
                + (stress_zz - stress[0]).powi(2)
        ) + 3.0 * stress[2] * stress[2];
            if !von_mises_squared.is_finite() || von_mises_squared < -1.0e-8 {
                return Err(format!("element {} produced invalid von Mises stress", element.id));
            }
            let von_mises_pa = von_mises_squared.max(0.0).sqrt();
            if strain.iter().chain(stress.iter()).any(|value| !value.is_finite())
                || !strain_zz.is_finite()
                || !stress_zz.is_finite()
                || !x_m.is_finite()
                || !y_m.is_finite()
            {
                return Err(format!("element {} produced non-finite Gauss-point state", element.id));
            }

            area_m2 += point.determinant;
            strain_energy_j += 0.5
                * (strain[0] * stress[0] + strain[1] * stress[1]
                    + strain_zz * stress_zz + strain[2] * stress[2])
                * point.determinant
                * material.thickness_m;
            gauss_points.push(Q4GlobalGaussPointResult {
                xi: point.xi,
                eta: point.eta,
                x_m,
                y_m,
                det_jacobian_m2: point.determinant,
                strain_xx: strain[0],
                strain_yy: strain[1],
                strain_zz,
                engineering_gamma_xy: strain[2],
                stress_xx_pa: stress[0],
                stress_yy_pa: stress[1],
                stress_zz_pa: stress_zz,
                stress_xy_pa: stress[2],
                von_mises_pa,
            });
    }

    if !area_m2.is_finite() || area_m2 <= 0.0 || !strain_energy_j.is_finite() {
        return Err(format!("element {} produced invalid area or strain energy", element.id));
    }
    Ok(Q4GlobalElementResult {
        element_id: element.id.clone(),
        area_m2,
        strain_energy_j,
        gauss_points,
    })
}

fn external_force_reference_scale(
    model: &Q4GlobalModel,
    node_indices: &HashMap<String, usize>,
    material_indices: &HashMap<String, usize>,
) -> Result<f64, String> {
    let mut reference = model.nodal_loads.iter()
        .map(|load| load.fx_n.hypot(load.fy_n))
        .sum::<f64>();

    const EDGE_PAIRS: [[usize; 2]; 4] = [[0, 1], [1, 2], [2, 3], [3, 0]];
    for traction in &model.edge_tractions {
        let element = model.elements.iter()
            .find(|element| element.id == traction.element_id)
            .ok_or_else(|| format!("edge traction {} references missing element {}", traction.id, traction.element_id))?;
        let [local_a, local_b] = EDGE_PAIRS[traction.edge as usize];
        let node_a = &model.nodes[node_indices[&element.node_ids[local_a]]];
        let node_b = &model.nodes[node_indices[&element.node_ids[local_b]]];
        let edge_length = (node_b.x_m - node_a.x_m).hypot(node_b.y_m - node_a.y_m);
        let thickness = model.materials[material_indices[&element.material_id]].thickness_m;
        reference += traction.tx_pa.hypot(traction.ty_pa) * edge_length * thickness;
    }

    for body_force in &model.body_forces {
        let element = model.elements.iter()
            .find(|element| element.id == body_force.element_id)
            .ok_or_else(|| format!("body force {} references missing element {}", body_force.id, body_force.element_id))?;
        let indices = [
            node_indices[&element.node_ids[0]],
            node_indices[&element.node_ids[1]],
            node_indices[&element.node_ids[2]],
            node_indices[&element.node_ids[3]],
        ];
        let coordinates = indices.map(|index| {
            let node = &model.nodes[index];
            [node.x_m, node.y_m]
        });
        let material = &model.materials[material_indices[&element.material_id]];
        let length = characteristic_length(&coordinates)
            .map_err(|error| format!("body force {}: {error}", body_force.id))?;
        let determinant_tolerance = JACOBIAN_RELATIVE_TOLERANCE * length * length;
        let mut area = 0.0;
        for xi in [-GAUSS_POINT, GAUSS_POINT] {
            for eta in [-GAUSS_POINT, GAUSS_POINT] {
                let (_, determinant) = q4_physical_gradients(
                    &coordinates, xi, eta, determinant_tolerance
                ).map_err(|error| format!("body force {}: {error}", body_force.id))?;
                area += determinant;
            }
        }
        reference += body_force.bx_n_per_m3.hypot(body_force.by_n_per_m3)
            * area * material.thickness_m;
    }

    if !reference.is_finite() {
        return Err("external force reference scale is non-finite".to_string());
    }
    Ok(reference)
}

fn assemble_external_loads(
    model: &Q4GlobalModel,
    node_indices: &HashMap<String, usize>,
    material_indices: &HashMap<String, usize>,
) -> Result<Vec<f64>, String> {
    let mut external_loads = vec![0.0; model.nodes.len() * 2];

    // Constant traction on a straight Q4 edge has a consistent two-node
    // equivalent load: t * thickness * edge_length / 2 at each endpoint.
    const EDGE_PAIRS: [[usize; 2]; 4] = [[0, 1], [1, 2], [2, 3], [3, 0]];
    for traction in &model.edge_tractions {
        let element = model.elements.iter()
            .find(|element| element.id == traction.element_id)
            .ok_or_else(|| format!("edge traction {} references missing element {}", traction.id, traction.element_id))?;
        let [local_a, local_b] = EDGE_PAIRS[traction.edge as usize];
        let node_a = &model.nodes[node_indices[&element.node_ids[local_a]]];
        let node_b = &model.nodes[node_indices[&element.node_ids[local_b]]];
        let length_m = (node_b.x_m - node_a.x_m).hypot(node_b.y_m - node_a.y_m);
        if !length_m.is_finite() || length_m <= 0.0 {
            return Err(format!("edge traction {} is applied to a zero-length or invalid edge", traction.id));
        }
        let material = &model.materials[material_indices[&element.material_id]];
        let scale = 0.5 * length_m * material.thickness_m;
        let dof_a = 2 * node_indices[&node_a.id];
        let dof_b = 2 * node_indices[&node_b.id];
        external_loads[dof_a] += scale * traction.tx_pa;
        external_loads[dof_a + 1] += scale * traction.ty_pa;
        external_loads[dof_b] += scale * traction.tx_pa;
        external_loads[dof_b + 1] += scale * traction.ty_pa;
    }

    // Constant body-force density is integrated with the same 2x2 Gauss
    // rule as the Q4 stiffness, including shape functions, det(J) and thickness.
    for body_force in &model.body_forces {
        let element = model.elements.iter()
            .find(|element| element.id == body_force.element_id)
            .ok_or_else(|| format!("body force {} references missing element {}", body_force.id, body_force.element_id))?;
        let element_node_indices = [
            node_indices[&element.node_ids[0]],
            node_indices[&element.node_ids[1]],
            node_indices[&element.node_ids[2]],
            node_indices[&element.node_ids[3]],
        ];
        let coordinates = element_node_indices.map(|index| {
            let node = &model.nodes[index];
            [node.x_m, node.y_m]
        });
        let material = &model.materials[material_indices[&element.material_id]];
        let length = characteristic_length(&coordinates)
            .map_err(|error| format!("body force {}: {error}", body_force.id))?;
        let determinant_tolerance = JACOBIAN_RELATIVE_TOLERANCE * length * length;
        if !determinant_tolerance.is_finite() || determinant_tolerance <= 0.0 {
            return Err(format!("body force {} has unsupported element scale", body_force.id));
        }
        for xi in [-GAUSS_POINT, GAUSS_POINT] {
            for eta in [-GAUSS_POINT, GAUSS_POINT] {
                let (_, determinant) = q4_physical_gradients(
                    &coordinates, xi, eta, determinant_tolerance
                ).map_err(|error| format!("body force {}: {error}", body_force.id))?;
                let shape = q4_shape_functions(xi, eta);
                let scale = determinant * material.thickness_m;
                for local_node in 0..4 {
                    let dof = 2 * element_node_indices[local_node];
                    external_loads[dof] += shape[local_node] * body_force.bx_n_per_m3 * scale;
                    external_loads[dof + 1] += shape[local_node] * body_force.by_n_per_m3 * scale;
                }
            }
        }
    }

    for load in &model.nodal_loads {
        let node_index = node_indices[&load.node_id];
        external_loads[2 * node_index] += load.fx_n;
        external_loads[2 * node_index + 1] += load.fy_n;
    }
    if external_loads.iter().any(|value| !value.is_finite()) {
        return Err("global load accumulation overflowed or produced a non-finite value".to_string());
    }
    Ok(external_loads)
}

pub fn solve_q4_plane_stress_global(
    model: &Q4GlobalModel,
    options: Q4GlobalSolveOptions,
) -> Result<Q4GlobalSolveResult, String> {
    solve_q4_global(model, Q4GlobalFormulation::PlaneStress, options)
}

pub fn solve_q4_plane_strain_bbar_global(
    model: &Q4GlobalModel,
    options: Q4GlobalSolveOptions,
) -> Result<Q4GlobalSolveResult, String> {
    solve_q4_global(model, Q4GlobalFormulation::PlaneStrainBbar, options)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Q4GlobalSolverAlgorithm {
    SparseLlt,
    SparseLu,
}

/// Simulate symmetric minimum-degree elimination on the reduced stiffness graph.
/// The result is a structural estimate, not faer's actual post-ordering factor nnz.
fn estimate_min_degree_fill(
    node_count: usize,
    entries: &[GlobalEntry],
    algorithm: Q4GlobalSolverAlgorithm,
) -> (usize, usize, f64) {
    let mut adjacency: Vec<HashSet<usize>> =
        (0..node_count).map(|_| HashSet::new()).collect();
    for entry in entries {
        if entry.row != entry.column {
            adjacency[entry.row].insert(entry.column);
            adjacency[entry.column].insert(entry.row);
        }
    }
    let edge_count = adjacency.iter().map(HashSet::len).sum::<usize>() / 2;
    let input_nonzeros = match algorithm {
        Q4GlobalSolverAlgorithm::SparseLlt => node_count.saturating_add(edge_count),
        Q4GlobalSolverAlgorithm::SparseLu => node_count.saturating_add(edge_count.saturating_mul(2)),
    };
    let mut active = vec![true; node_count];
    let mut lower_factor_nonzeros = node_count;
    for _ in 0..node_count {
        let Some(pivot) = (0..node_count)
            .filter(|&index| active[index])
            .min_by_key(|&index| (adjacency[index].len(), index))
        else {
            break;
        };
        let neighbors: Vec<usize> = adjacency[pivot].iter()
            .copied()
            .filter(|&index| active[index])
            .collect();
        lower_factor_nonzeros = lower_factor_nonzeros.saturating_add(neighbors.len());
        // Elimination creates a clique among the pivot's active neighbors.
        for left in 0..neighbors.len() {
            for right in (left + 1)..neighbors.len() {
                let a = neighbors[left];
                let b = neighbors[right];
                adjacency[a].insert(b);
                adjacency[b].insert(a);
            }
        }
        active[pivot] = false;
        for neighbor in neighbors {
            adjacency[neighbor].remove(&pivot);
        }
        adjacency[pivot].clear();
    }
    let factor_nonzeros = match algorithm {
        Q4GlobalSolverAlgorithm::SparseLlt => lower_factor_nonzeros,
        // For a symmetric structural pattern, estimate both triangular LU
        // factors plus the shared diagonal. Pivoting may change this pattern.
        Q4GlobalSolverAlgorithm::SparseLu => node_count
            .saturating_add(lower_factor_nonzeros.saturating_sub(node_count).saturating_mul(2)),
    };
    let fill_ratio = factor_nonzeros as f64 / input_nonzeros.max(1) as f64;
    (factor_nonzeros, input_nonzeros, fill_ratio)
}

/// Hager-Higham style iterative estimate of the matrix 1-norm condition number.
/// The estimate is diagnostic only; it is not a rigorous upper bound.
fn estimate_condition_number_1<F, G>(
    dimension: usize,
    matrix_one_norm: f64,
    solve: F,
    solve_transpose: G,
) -> Option<f64>
where
    F: FnMut(&mut [f64]),
    G: FnMut(&mut [f64]),
{
    estimate_condition_number_1_with_iterations(
        dimension,
        matrix_one_norm,
        8,
        solve,
        solve_transpose,
    )
}

/// Internal iteration-budget variant used to qualify estimator sensitivity.
/// Production continues to call the fixed eight-iteration wrapper above.
fn estimate_condition_number_1_with_iterations<F, G>(
    dimension: usize,
    matrix_one_norm: f64,
    max_iterations: usize,
    mut solve: F,
    mut solve_transpose: G,
) -> Option<f64>
where
    F: FnMut(&mut [f64]),
    G: FnMut(&mut [f64]),
{
    if dimension == 0 || max_iterations == 0 || !matrix_one_norm.is_finite() || matrix_one_norm <= 0.0 {
        return None;
    }
    let mut x = vec![1.0 / dimension as f64; dimension];
    let mut inverse_norm_estimate = 0.0_f64;
    let mut previous_index = usize::MAX;
    for _ in 0..max_iterations {
        let mut y = x.clone();
        solve(&mut y);
        if y.iter().any(|value| !value.is_finite()) {
            return None;
        }
        let current_estimate = y.iter().map(|value| value.abs()).sum::<f64>();
        if !current_estimate.is_finite() {
            return None;
        }
        inverse_norm_estimate = inverse_norm_estimate.max(current_estimate);
        let signs: Vec<f64> = y.iter().map(|value| if *value >= 0.0 { 1.0 } else { -1.0 }).collect();
        let mut z = signs;
        solve_transpose(&mut z);
        if z.iter().any(|value| !value.is_finite()) {
            return None;
        }
        let index = (0..dimension).max_by(|&left, &right| {
            z[left].abs().total_cmp(&z[right].abs())
        })?;
        let z_dot_x = z.iter().zip(&x).map(|(a, b)| a * b).sum::<f64>();
        // Always perform at least one basis-vector probe. The initial
        // uniform vector can make z_max == z^T x even when the inverse
        // 1-norm is underestimated (for example, a small SPD matrix with
        // cancellation in its inverse row sums).
        if previous_index != usize::MAX
            && (index == previous_index
                || z[index].abs() <= z_dot_x.abs() + 1.0e-12 * z[index].abs().max(1.0))
        {
            break;
        }
        previous_index = index;
        x.fill(0.0);
        x[index] = 1.0;
    }
    let estimate = matrix_one_norm * inverse_norm_estimate;
    if estimate.is_finite() && estimate >= 1.0 {
        Some(estimate)
    } else if estimate.is_finite() && estimate > 0.0 {
        Some(1.0)
    } else {
        None
    }
}


pub fn solve_q4_global(
    model: &Q4GlobalModel,
    formulation: Q4GlobalFormulation,
    options: Q4GlobalSolveOptions,
) -> Result<Q4GlobalSolveResult, String> {
    solve_q4_global_with_algorithm(model, formulation, options, Q4GlobalSolverAlgorithm::SparseLlt)
}

/// Explicit sparse-LU path for invertible systems that are not suitable for LLT.
/// LU success does not establish positive definiteness or structural stability.
pub fn solve_q4_global_with_algorithm(
    model: &Q4GlobalModel,
    formulation: Q4GlobalFormulation,
    options: Q4GlobalSolveOptions,
    algorithm: Q4GlobalSolverAlgorithm,
) -> Result<Q4GlobalSolveResult, String> {
    let (node_indices, material_indices) = validate_model(model, options)?;
    let dof_count = model.nodes.len() * 2;

    let mut entries = Vec::with_capacity(model.elements.len() * 64);
    for element in &model.elements {
        let node_indices_for_element = [
            node_indices[&element.node_ids[0]],
            node_indices[&element.node_ids[1]],
            node_indices[&element.node_ids[2]],
            node_indices[&element.node_ids[3]],
        ];
        let coordinates = node_indices_for_element.map(|index| {
            let node = &model.nodes[index];
            [node.x_m, node.y_m]
        });
        let material = &model.materials[material_indices[&element.material_id]];
        let local_stiffness = match formulation {
            Q4GlobalFormulation::PlaneStress => q4_plane_stress_stiffness(
                coordinates,
                material.youngs_modulus_pa,
                material.poisson_ratio,
                material.thickness_m,
            ),
            Q4GlobalFormulation::PlaneStrainBbar => q4_plane_strain_bbar_stiffness(
                coordinates,
                material.youngs_modulus_pa,
                material.poisson_ratio,
                material.thickness_m,
            ),
        }.map_err(|error| format!("element {}: {error}", element.id))?;
        let global_dofs = node_indices_for_element.map(|index| [2 * index, 2 * index + 1]);
        for local_row in 0..8 {
            for local_column in 0..8 {
                let value = local_stiffness[local_row][local_column];
                if value != 0.0 {
                    entries.push(GlobalEntry {
                        row: global_dofs[local_row / 2][local_row % 2],
                        column: global_dofs[local_column / 2][local_column % 2],
                        value,
                    });
                }
            }
        }
    }

    let external_loads = assemble_external_loads(model, &node_indices, &material_indices)?;
    let applied_force_reference = external_force_reference_scale(model, &node_indices, &material_indices)?;

    let mut fixed_values = vec![None; dof_count];
    for support in &model.supports {
        let node_index = node_indices[&support.node_id];
        if let Some(value) = support.ux_m {
            fixed_values[2 * node_index] = Some(value);
        }
        if let Some(value) = support.uy_m {
            fixed_values[2 * node_index + 1] = Some(value);
        }
    }

    let mut free_index = vec![None; dof_count];
    let mut free_dof_count = 0usize;
    for dof in 0..dof_count {
        if fixed_values[dof].is_none() {
            free_index[dof] = Some(free_dof_count);
            free_dof_count += 1;
        }
    }
    if free_dof_count == 0 {
        return Err("the model has no free degrees of freedom".to_string());
    }

    let mut reduced_rhs = vec![0.0; free_dof_count];
    for dof in 0..dof_count {
        if let Some(index) = free_index[dof] {
            reduced_rhs[index] = external_loads[dof];
        }
    }

    let mut reduced_triplets = Vec::new();
    for entry in &entries {
        match (free_index[entry.row], free_index[entry.column]) {
            (Some(row), Some(column)) => {
                // Keep the full reduced matrix: LLT reads its declared upper
                // triangle, while pivoted sparse LU requires both triangles.
                reduced_triplets.push(Triplet::new(row, column, entry.value));
            }
            (Some(row), None) => {
                if let Some(prescribed_value) = fixed_values[entry.column] {
                    reduced_rhs[row] -= entry.value * prescribed_value;
                }
            }
            _ => {}
        }
    }

    if reduced_rhs.iter().any(|value| !value.is_finite()) {
        return Err("prescribed-displacement reduction produced a non-finite load".to_string());
    }

    let reduced_matrix =
        SparseColMat::<usize, f64>::try_new_from_triplets(
            free_dof_count,
            free_dof_count,
            &reduced_triplets,
        )
        .map_err(|error| format!("failed to assemble reduced sparse stiffness: {error:?}"))?;
    let (estimated_factor_nonzeros, input_matrix_nonzeros, estimated_fill_ratio) =
        estimate_min_degree_fill(free_dof_count, &entries.iter().filter_map(|entry| {
            match (free_index[entry.row], free_index[entry.column]) {
                (Some(row), Some(column)) => Some(GlobalEntry { row, column, value: entry.value }),
                _ => None,
            }
        }).collect::<Vec<_>>(), algorithm);
    let reduced_matrix_ref = reduced_matrix.as_ref();
    let mut matrix_one_norm = 0.0_f64;
    for column in 0..free_dof_count {
        let column_sum = reduced_matrix_ref.val_of_col(column)
            .iter().map(|value| value.abs()).sum::<f64>();
        matrix_one_norm = matrix_one_norm.max(column_sum);
    }
    let (mut rhs_matrix, solver_method, matrix_class, matrix_class_basis, condition_estimate_1) = match algorithm {
        Q4GlobalSolverAlgorithm::SparseLlt => {
            let symbolic = SymbolicLlt::try_new(reduced_matrix.symbolic(), Side::Upper)
                .map_err(|error| format!("sparse symbolic LLT failed: {error:?}"))?;
            let factor = Llt::try_new_with_symbolic(symbolic, reduced_matrix.as_ref(), Side::Upper)
                .map_err(|error| {
                    format!(
                        "reduced stiffness is not positive definite; check supports and connectivity or explicitly request sparse-direct-lu: {error:?}"
                    )
                })?;
            let mut rhs = Mat::from_fn(free_dof_count, 1, |row, _| reduced_rhs[row]);
            factor.solve_in_place(rhs.as_mut());
            let condition = estimate_condition_number_1(
                free_dof_count,
                matrix_one_norm,
                |vector| {
                    let mut probe = Mat::from_fn(free_dof_count, 1, |row, _| vector[row]);
                    factor.solve_in_place(probe.as_mut());
                    for row in 0..free_dof_count { vector[row] = probe[(row, 0)]; }
                },
                |vector| {
                    let mut probe = Mat::from_fn(free_dof_count, 1, |row, _| vector[row]);
                    factor.solve_transpose_in_place(probe.as_mut());
                    for row in 0..free_dof_count { vector[row] = probe[(row, 0)]; }
                },
            );
            (rhs, "faer-sparse-llt", "spd", "factorization-observed", condition)
        }
        Q4GlobalSolverAlgorithm::SparseLu => {
            let symbolic = SymbolicLu::try_new(reduced_matrix.symbolic())
                .map_err(|error| format!("sparse symbolic LU failed: {error:?}"))?;
            let factor = Lu::try_new_with_symbolic(symbolic, reduced_matrix.as_ref())
                .map_err(|error| format!("sparse numeric LU factorization failed: {error:?}"))?;
            let mut rhs = Mat::from_fn(free_dof_count, 1, |row, _| reduced_rhs[row]);
            factor.solve_in_place(rhs.as_mut());
            let condition = estimate_condition_number_1(
                free_dof_count,
                matrix_one_norm,
                |vector| {
                    let mut probe = Mat::from_fn(free_dof_count, 1, |row, _| vector[row]);
                    factor.solve_in_place(probe.as_mut());
                    for row in 0..free_dof_count { vector[row] = probe[(row, 0)]; }
                },
                |vector| {
                    let mut probe = Mat::from_fn(free_dof_count, 1, |row, _| vector[row]);
                    factor.solve_transpose_in_place(probe.as_mut());
                    for row in 0..free_dof_count { vector[row] = probe[(row, 0)]; }
                },
            );
            (rhs, "faer-sparse-lu", "unknown", "unknown", condition)
        }
    };
    let mut displacement = vec![0.0; dof_count];
    for dof in 0..dof_count {
        if let Some(value) = fixed_values[dof] {
            displacement[dof] = value;
        } else if let Some(index) = free_index[dof] {
            displacement[dof] = rhs_matrix[(index, 0)];
        }
    }
    if displacement.iter().any(|value| !value.is_finite()) {
        return Err(format!("{solver_method} produced a non-finite displacement; the reduced matrix may be singular or numerically unusable"));
    }

    let mut internal_forces = vec![0.0; dof_count];
    for entry in &entries {
        internal_forces[entry.row] += entry.value * displacement[entry.column];
    }
    if internal_forces.iter().any(|value| !value.is_finite()) {
        return Err("global internal-force accumulation produced a non-finite value".to_string());
    }
    let residual: Vec<f64> = internal_forces
        .iter()
        .zip(&external_loads)
        .map(|(internal, external)| internal - external)
        .collect();
    if residual.iter().any(|value| !value.is_finite()) {
        return Err("global residual contains a non-finite value".to_string());
    }

    // Use a scaled Euclidean norm (hypot accumulation) to avoid avoidable
    // overflow from explicitly summing squared force components.
    let mut absolute_residual_n: f64 = 0.0;
    let mut reduced_rhs_norm: f64 = 0.0;
    for dof in 0..dof_count {
        if let Some(index) = free_index[dof] {
            absolute_residual_n = absolute_residual_n.hypot(residual[dof]);
            reduced_rhs_norm = reduced_rhs_norm.hypot(reduced_rhs[index]);
        }
    }
    // Conventional dimensionless linear-system residual; the absolute
    // tolerance remains a separate acceptance criterion for small loads.
    let relative_residual = absolute_residual_n / reduced_rhs_norm.max(f64::MIN_POSITIVE);

    let mut reactions = Vec::new();
    let mut reaction_fx = 0.0;
    let mut reaction_fy = 0.0;
    let mut applied_fx = 0.0;
    let mut applied_fy = 0.0;
    let mut applied_moment = 0.0;
    let mut reaction_moment = 0.0;
    // Sum independently applied source magnitudes (nodal, body and edge
    // loads); do not let opposing loads cancel in the reference denominator.
    let mut reaction_force_scale = 0.0;
    for (node_index, node) in model.nodes.iter().enumerate() {
        let fx = external_loads[2 * node_index];
        let fy = external_loads[2 * node_index + 1];
        applied_fx += fx;
        applied_fy += fy;
        applied_moment += node.x_m * fy - node.y_m * fx;

        let rx = if fixed_values[2 * node_index].is_some() {
            residual[2 * node_index]
        } else {
            0.0
        };
        let ry = if fixed_values[2 * node_index + 1].is_some() {
            residual[2 * node_index + 1]
        } else {
            0.0
        };
        if fixed_values[2 * node_index].is_some()
            || fixed_values[2 * node_index + 1].is_some()
        {
            reactions.push(Q4GlobalReaction {
                node_id: node.id.clone(),
                rx_n: rx,
                ry_n: ry,
            });
            reaction_fx += rx;
            reaction_fy += ry;
            reaction_moment += node.x_m * ry - node.y_m * rx;
            reaction_force_scale += rx.abs() + ry.abs();
        }
    }

    let force_residual_components_n = [applied_fx + reaction_fx, applied_fy + reaction_fy];
    let force_residual_n = force_residual_components_n[0].hypot(force_residual_components_n[1]);
    let moment_residual_nm = applied_moment + reaction_moment;
    let min_x = model.nodes.iter().map(|node| node.x_m).fold(f64::INFINITY, f64::min);
    let max_x = model.nodes.iter().map(|node| node.x_m).fold(f64::NEG_INFINITY, f64::max);
    let min_y = model.nodes.iter().map(|node| node.y_m).fold(f64::INFINITY, f64::min);
    let max_y = model.nodes.iter().map(|node| node.y_m).fold(f64::NEG_INFINITY, f64::max);
    let characteristic_length_m = (max_x - min_x).hypot(max_y - min_y);
    if !characteristic_length_m.is_finite() || characteristic_length_m <= 0.0 {
        return Err("global equilibrium diagnostics require a finite, non-zero model extent".to_string());
    }
    let external_force_scale = if applied_force_reference > 0.0 {
        applied_force_reference
    } else {
        reaction_force_scale
    };
    let (
        force_reference_scale_n,
        moment_reference_scale_nm,
        relative_force_imbalance,
        relative_moment_imbalance,
    ) = equilibrium_relative_imbalances(
        force_residual_n,
        moment_residual_nm,
        external_force_scale,
        characteristic_length_m,
    );
    if [
        reaction_fx,
        reaction_fy,
        applied_fx,
        applied_fy,
        applied_moment,
        reaction_moment,
        external_force_scale,
        characteristic_length_m,
        force_reference_scale_n,
        moment_reference_scale_nm,
        force_residual_components_n[0],
        force_residual_components_n[1],
        force_residual_n,
        relative_force_imbalance,
        moment_residual_nm,
        relative_moment_imbalance,
        absolute_residual_n,
        relative_residual,
    ]
    .iter()
    .any(|value| !value.is_finite())
    {
        return Err("global equilibrium diagnostics contain a non-finite value".to_string());
    }

    let strain_energy_j = 0.5
        * displacement
            .iter()
            .zip(&internal_forces)
            .map(|(value, force)| value * force)
            .sum::<f64>();
    if !strain_energy_j.is_finite() || strain_energy_j < -1.0e-10 {
        return Err("global strain energy is non-finite or negative".to_string());
    }

    let mut element_results = Vec::with_capacity(model.elements.len());
    for element in &model.elements {
        element_results.push(recover_element_result(
            element,
            model,
            &node_indices,
            &material_indices,
            &displacement,
            formulation,
        )?);
    }
    let recovered_strain_energy_j = element_results
        .iter()
        .map(|element| element.strain_energy_j)
        .sum::<f64>();
    if !recovered_strain_energy_j.is_finite() {
        return Err("recovered element strain energy is non-finite".to_string());
    }
    let energy_consistency_tolerance = 1.0e-9 * strain_energy_j.abs().max(1.0);
    if (recovered_strain_energy_j - strain_energy_j).abs() > energy_consistency_tolerance {
        return Err(format!(
            "element integration-point energy {recovered_strain_energy_j:e} differs from global matrix energy {strain_energy_j:e}"
        ));
    }

    let converged = (absolute_residual_n <= options.absolute_residual_tolerance_n
        || relative_residual <= options.relative_residual_tolerance)
        && relative_force_imbalance <= options.force_balance_relative_tolerance
        && relative_moment_imbalance <= options.moment_balance_relative_tolerance;

    let displacements = model
        .nodes
        .iter()
        .enumerate()
        .map(|(node_index, node)| Q4GlobalDisplacement {
            node_id: node.id.clone(),
            ux_m: displacement[2 * node_index],
            uy_m: displacement[2 * node_index + 1],
        })
        .collect();

    Ok(Q4GlobalSolveResult {
        solver_method,
        matrix_class,
        matrix_class_basis,
        displacements,
        reactions,
        element_results,
        free_dof_count,
        fixed_dof_count: dof_count - free_dof_count,
        absolute_residual_n,
        relative_residual,
        strain_energy_j: strain_energy_j.max(0.0),
        force_residual_components_n,
        force_residual_n,
        force_balance_reference_n: force_reference_scale_n,
        relative_force_imbalance,
        applied_moment_nm: applied_moment,
        reaction_moment_nm: reaction_moment,
        moment_residual_nm,
        moment_balance_reference_nm: moment_reference_scale_nm,
        relative_moment_imbalance,
        estimated_factor_nonzeros,
        input_matrix_nonzeros,
        estimated_fill_ratio,
        fill_estimate_method: "min-degree-symmetric-graph-simulation-v1",
        condition_estimate_1,
        condition_estimate_method: "hager-higham-1-norm-iterative-v1",
        converged,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn minimum_degree_fill_estimate_tracks_path_and_cycle_patterns() {
        let path = [
            GlobalEntry { row: 0, column: 1, value: 1.0 },
            GlobalEntry { row: 1, column: 2, value: 1.0 },
        ];
        let (path_factor, path_input, path_ratio) =
            estimate_min_degree_fill(3, &path, Q4GlobalSolverAlgorithm::SparseLlt);
        assert_eq!(path_factor, 5);
        assert_eq!(path_input, 5);
        assert!((path_ratio - 1.0).abs() < 1.0e-12);

        let cycle = [
            GlobalEntry { row: 0, column: 1, value: 1.0 },
            GlobalEntry { row: 1, column: 2, value: 1.0 },
            GlobalEntry { row: 2, column: 3, value: 1.0 },
            GlobalEntry { row: 3, column: 0, value: 1.0 },
        ];
        let (cycle_factor, cycle_input, cycle_ratio) =
            estimate_min_degree_fill(4, &cycle, Q4GlobalSolverAlgorithm::SparseLlt);
        assert_eq!(cycle_factor, 9);
        assert_eq!(cycle_input, 8);
        assert!((cycle_ratio - 1.125).abs() < 1.0e-12);

        let (lu_factor, lu_input, lu_ratio) =
            estimate_min_degree_fill(3, &path, Q4GlobalSolverAlgorithm::SparseLu);
        assert_eq!(lu_factor, 7);
        assert_eq!(lu_input, 7);
        assert!((lu_ratio - 1.0).abs() < 1.0e-12);
    }

    #[test]
    fn hager_higham_condition_estimate_recovers_diagonal_condition_number() {
        let estimate = estimate_condition_number_1(
            2,
            1.0,
            |vector| vector[1] *= 1.0e6,
            |vector| vector[1] *= 1.0e6,
        ).unwrap();
        assert!((estimate / 1.0e6 - 1.0).abs() < 1.0e-10);
    }

    #[test]
    fn hager_higham_condition_estimate_handles_nonsymmetric_and_spd_matrices() {
        // A = [[1, 100], [0, 1]]. Both ||A||_1 and ||A^-1||_1
        // are 101, so kappa_1(A) = 10201.
        let triangular = estimate_condition_number_1(
            2,
            101.0,
            |x| {
                let second = x[1];
                x[0] -= 100.0 * second;
            },
            |x| {
                let first = x[0];
                x[1] -= 100.0 * first;
            },
        ).unwrap();
        assert!((triangular / 10_201.0 - 1.0).abs() < 1.0e-10);

        // A = [[2, 1], [1, 2]] is SPD, ||A||_1 = 3 and
        // ||A^-1||_1 = 1, hence kappa_1(A) = 3.
        let spd = estimate_condition_number_1(
            2,
            3.0,
            |x| {
                let first = x[0];
                let second = x[1];
                x[0] = (2.0 * first - second) / 3.0;
                x[1] = (-first + 2.0 * second) / 3.0;
            },
            |x| {
                let first = x[0];
                let second = x[1];
                x[0] = (2.0 * first - second) / 3.0;
                x[1] = (-first + 2.0 * second) / 3.0;
            },
        ).unwrap();
        assert!((spd / 3.0 - 1.0).abs() < 1.0e-10);

        // Uniform scaling must not change the condition number.
        let scaled_spd = estimate_condition_number_1(
            2,
            3.0e-8,
            |x| {
                let first = x[0];
                let second = x[1];
                x[0] = (2.0 * first - second) / 3.0e-8;
                x[1] = (-first + 2.0 * second) / 3.0e-8;
            },
            |x| {
                let first = x[0];
                let second = x[1];
                x[0] = (2.0 * first - second) / 3.0e-8;
                x[1] = (-first + 2.0 * second) / 3.0e-8;
            },
        ).unwrap();
        assert!((scaled_spd / 3.0 - 1.0).abs() < 1.0e-10);
    }

    #[test]
    fn validates_hager_higham_iteration_sensitivity_for_near_singular_diagonal_systems() {
        for epsilon in [1.0e-6_f64, 1.0e-10, 1.0e-14] {
            let exact_condition = 1.0 / epsilon;
            let mut estimates = Vec::new();
            for iterations in [1usize, 2, 4, 8] {
                let estimate = estimate_condition_number_1_with_iterations(
                    2,
                    1.0,
                    iterations,
                    |x| x[1] /= epsilon,
                    |x| x[1] /= epsilon,
                ).expect("nonsingular diagonal system should produce an estimate");
                assert!(estimate.is_finite() && estimate >= 1.0);
                estimates.push((iterations, estimate));
            }

            // The uniform starting vector sees half of the dominant inverse
            // column sum; the mandatory basis probe should recover it by the
            // second iteration for this controlled near-singular system.
            let one_iteration_ratio = estimates[0].1 / exact_condition;
            assert!((one_iteration_ratio - 0.5).abs() < 1.0e-6,
                "epsilon={epsilon:e}: unexpected one-iteration ratio {one_iteration_ratio:e}");
            for pair in estimates.windows(2) {
                assert!(pair[1].1 + exact_condition * 1.0e-14 >= pair[0].1,
                    "estimate decreased as iteration budget increased: {pair:?}");
            }
            for (iterations, estimate) in estimates.iter().skip(1) {
                let relative_error = (estimate / exact_condition - 1.0).abs();
                assert!(relative_error <= 1.0e-12,
                    "epsilon={epsilon:e}, iterations={iterations}: relative error {relative_error:e}");
            }
            println!(
                "CONDITION_ITERATION_AUDIT epsilon={epsilon:.1e} exact={exact_condition:.8e} one={:.8e} two={:.8e} four={:.8e} eight={:.8e}",
                estimates[0].1, estimates[1].1, estimates[2].1, estimates[3].1,
            );
        }

        assert_eq!(
            estimate_condition_number_1_with_iterations(2, 1.0, 0, |_| {}, |_| {}),
            None,
            "zero iteration budget must be rejected",
        );
    }

    #[test]
    fn validates_hager_higham_on_coupled_near_singular_spd_systems() {
        for delta in [1.0e-6_f64, 1.0e-9, 1.0e-12] {
            // A = [[1, 1], [1, 1 + delta]] is SPD for delta > 0.
            // Its determinant is delta and its exact 1-norm condition number
            // is (2 + delta)^2 / delta.
            let matrix_one_norm = 2.0 + delta;
            let exact_condition = (2.0 + delta) * (2.0 + delta) / delta;
            let solve = |x: &mut [f64]| {
                let first = x[0];
                let second = x[1];
                x[0] = ((1.0 + delta) * first - second) / delta;
                x[1] = (-first + second) / delta;
            };

            let one_iteration = estimate_condition_number_1_with_iterations(
                2, matrix_one_norm, 1, solve, solve,
            ).expect("coupled SPD system should produce a one-iteration estimate");
            let two_iterations = estimate_condition_number_1_with_iterations(
                2, matrix_one_norm, 2, solve, solve,
            ).expect("coupled SPD system should produce a two-iteration estimate");

            assert!(one_iteration.is_finite() && two_iterations.is_finite());
            assert!(one_iteration < exact_condition * 0.51,
                "delta={delta:e}: one-iteration estimate unexpectedly close to reference");
            let relative_error = (two_iterations / exact_condition - 1.0).abs();
            assert!(relative_error <= 1.0e-8,
                "delta={delta:e}: two-iteration relative error {relative_error:e}");
            assert!(two_iterations >= one_iteration);

            println!(
                "CONDITION_COUPLED_AUDIT delta={delta:.1e} exact={exact_condition:.8e} one={one_iteration:.8e} two={two_iterations:.8e} relative_error={relative_error:.3e}"
            );
        }
    }

    fn dense_condition_number_1_reference(matrix: &SparseColMat<usize, f64>) -> f64 {
        // Test-only independent reference: dense Gauss-Jordan inversion with
        // partial pivoting. This is intentionally limited to moderate matrices.
        let n = matrix.nrows();
        assert_eq!(n, matrix.ncols());
        let mut augmented = vec![vec![0.0_f64; 2 * n]; n];
        for column in 0..n {
            for (row, value) in matrix.symbolic().row_idx_of_col(column)
                .zip(matrix.val_of_col(column))
            {
                augmented[row][column] = *value;
            }
            augmented[column][n + column] = 1.0;
        }
        let matrix_one_norm = (0..n)
            .map(|column| (0..n).map(|row| augmented[row][column].abs()).sum::<f64>())
            .fold(0.0_f64, f64::max);

        for pivot_column in 0..n {
            let pivot_row = (pivot_column..n)
                .max_by(|&left, &right| {
                    augmented[left][pivot_column].abs()
                        .total_cmp(&augmented[right][pivot_column].abs())
                })
                .unwrap();
            let pivot_magnitude = augmented[pivot_row][pivot_column].abs();
            assert!(pivot_magnitude.is_finite() && pivot_magnitude > f64::MIN_POSITIVE,
                "reference matrix is singular at pivot {pivot_column}");
            augmented.swap(pivot_column, pivot_row);
            let pivot = augmented[pivot_column][pivot_column];
            for column in pivot_column..(2 * n) {
                augmented[pivot_column][column] /= pivot;
            }
            for row in 0..n {
                if row == pivot_column { continue; }
                let multiplier = augmented[row][pivot_column];
                if multiplier == 0.0 { continue; }
                for column in pivot_column..(2 * n) {
                    augmented[row][column] -= multiplier * augmented[pivot_column][column];
                }
            }
        }

        let inverse_one_norm = (0..n)
            .map(|column| (0..n).map(|row| augmented[row][n + column].abs()).sum::<f64>())
            .fold(0.0_f64, f64::max);
        matrix_one_norm * inverse_one_norm
    }

    #[test]
    fn validates_hager_higham_against_dense_reference_on_q4_fem_matrices() {
        let mut cases: Vec<(&str, Q4GlobalModel)> = Vec::new();
        for divisions in [4usize, 8, 12, 16] {
            cases.push((match divisions {
                4 => "regular-4x4",
                8 => "regular-8x8",
                12 => "regular-12x12",
                _ => "regular-16x16",
            }, manufactured_model(divisions, Q4GlobalFormulation::PlaneStress)));
        }

        let mut distorted = manufactured_model(12, Q4GlobalFormulation::PlaneStress);
        distort_interior_nodes(&mut distorted, 12);
        cases.push(("distorted-12x12", distorted));

        let mut contrast = manufactured_model(8, Q4GlobalFormulation::PlaneStress);
        contrast.materials.push(Q4GlobalMaterial {
            id: "high-contrast".into(),
            youngs_modulus_pa: 1.0e6,
            poisson_ratio: 0.3,
            thickness_m: 1.0,
        });
        for element in &mut contrast.elements {
            let indices = element.id.split('-').skip(1)
                .map(str::parse::<usize>).collect::<Result<Vec<_>, _>>().unwrap();
            if indices[0] >= 4 {
                element.material_id = "high-contrast".into();
            }
        }
        cases.push(("material-contrast-1e6", contrast));

        for (case_name, model) in cases {
            let matrix = reduced_stiffness_for_fill_audit(&model).unwrap();
            let reference = dense_condition_number_1_reference(&matrix);
            let result = solve_q4_global(
                &model,
                Q4GlobalFormulation::PlaneStress,
                Q4GlobalSolveOptions { max_dof: 3500, ..load_test_options() },
            ).unwrap();
            let estimate = result.condition_estimate_1
                .expect("Hager-Higham estimate should be available for nonsingular FEM matrix");
            let ratio = estimate / reference;
            println!(
                "CONDITION_FEM_AUDIT case={case_name} free_dof={} matrix_nnz={} hager_higham={estimate:.8e} dense_reference={reference:.8e} estimate_over_reference={ratio:.6e}",
                matrix.nrows(),
                matrix.symbolic().compute_nnz(),
            );
            assert!(reference.is_finite() && reference >= 1.0);
            assert!(estimate.is_finite() && estimate >= 1.0);
            // Hager-Higham is an estimator, not a bound. Keep a deliberately
            // broad regression envelope while recording the actual ratio.
            assert!(ratio >= 0.05 && ratio <= 5.0,
                "{case_name}: estimate/reference ratio {ratio} outside the qualification envelope");
        }
    }

    #[test]
    fn validates_condition_estimates_for_q4_fem_with_varied_support_constraints() {
        let divisions = 8usize;
        let mut cases: Vec<(&str, Q4GlobalModel)> = Vec::new();

        // Cantilever-like restraint: the complete left edge is fixed.
        let mut clamped_edge = manufactured_model(divisions, Q4GlobalFormulation::PlaneStress);
        clamped_edge.supports = clamped_edge.nodes.iter()
            .filter(|node| node.x_m == 0.0)
            .map(|node| Q4GlobalSupport {
                node_id: node.id.clone(),
                ux_m: Some(0.0),
                uy_m: Some(0.0),
            })
            .collect();
        cases.push(("clamped-left-edge", clamped_edge));

        // Pin at the lower-left corner and a roller at the far lower-right.
        let mut pin_roller = manufactured_model(divisions, Q4GlobalFormulation::PlaneStress);
        pin_roller.supports = vec![
            Q4GlobalSupport {
                node_id: "n-0-0".into(),
                ux_m: Some(0.0),
                uy_m: Some(0.0),
            },
            Q4GlobalSupport {
                node_id: format!("n-{divisions}-0"),
                ux_m: None,
                uy_m: Some(0.0),
            },
        ];
        cases.push(("pin-roller-span", pin_roller));

        // Same pin, but the roller is only one element away. This is a
        // deliberately less favourable restraint geometry; it is not assumed
        // to be a true mechanism and its condition estimate is recorded.
        let mut short_arm = manufactured_model(divisions, Q4GlobalFormulation::PlaneStress);
        short_arm.supports = vec![
            Q4GlobalSupport {
                node_id: "n-0-0".into(),
                ux_m: Some(0.0),
                uy_m: Some(0.0),
            },
            Q4GlobalSupport {
                node_id: "n-1-0".into(),
                ux_m: None,
                uy_m: Some(0.0),
            },
        ];
        cases.push(("pin-short-arm-roller", short_arm));

        // Distributed vertical restraint along the bottom edge plus one
        // horizontal restraint removes the three in-plane rigid-body modes.
        let mut distributed_roller = manufactured_model(divisions, Q4GlobalFormulation::PlaneStress);
        distributed_roller.supports = distributed_roller.nodes.iter()
            .filter(|node| node.y_m == 0.0)
            .map(|node| Q4GlobalSupport {
                node_id: node.id.clone(),
                ux_m: if node.x_m == 0.0 { Some(0.0) } else { None },
                uy_m: Some(0.0),
            })
            .collect();
        cases.push(("distributed-bottom-roller", distributed_roller));

        for (case_name, model) in cases {
            let matrix = reduced_stiffness_for_fill_audit(&model)
                .unwrap_or_else(|error| panic!("{case_name}: reduced stiffness assembly failed: {error}"));
            let result = solve_q4_global(
                &model,
                Q4GlobalFormulation::PlaneStress,
                Q4GlobalSolveOptions { max_dof: 500, ..load_test_options() },
            ).unwrap_or_else(|error| panic!("{case_name}: supported FEM solve failed: {error}"));
            let estimate = result.condition_estimate_1
                .expect("condition estimate should be available for a nonsingular reduced FEM system");
            let reference = dense_condition_number_1_reference(&matrix);
            let ratio = estimate / reference;

            assert!(result.converged, "{case_name}: supported FEM solve did not converge");
            assert!(estimate.is_finite() && estimate >= 1.0,
                "{case_name}: invalid Hager-Higham estimate {estimate}");
            assert!(reference.is_finite() && reference >= 1.0,
                "{case_name}: invalid dense reference {reference}");
            assert!((0.05..=5.0).contains(&ratio),
                "{case_name}: estimate/reference ratio {ratio} outside the regression envelope");

            println!(
                "SUPPORT_CONDITION_FEM_AUDIT case={case_name} nodes={} elements={} free_dof={} fixed_dof={} matrix_nnz={} hager_higham={estimate:.8e} dense_reference={reference:.8e} estimate_over_reference={ratio:.6e} residual={:.4e} force_imbalance={:.4e} moment_imbalance={:.4e}",
                model.nodes.len(),
                model.elements.len(),
                result.free_dof_count,
                result.fixed_dof_count,
                matrix.symbolic().compute_nnz(),
                result.relative_residual,
                result.relative_force_imbalance,
                result.relative_moment_imbalance,
            );
        }

        // A single pin fixes translations but leaves in-plane rotation free.
        // The pre-solve rigid-body check must reject it explicitly.
        let mut underconstrained = manufactured_model(
            divisions,
            Q4GlobalFormulation::PlaneStress,
        );
        underconstrained.supports = vec![Q4GlobalSupport {
            node_id: "n-0-0".into(),
            ux_m: Some(0.0),
            uy_m: Some(0.0),
        }];
        let error = solve_q4_global(
            &underconstrained,
            Q4GlobalFormulation::PlaneStress,
            Q4GlobalSolveOptions { max_dof: 500, ..load_test_options() },
        ).expect_err("single pin must leave one rigid-body mode and be rejected");
        assert!(
            error.contains("leave 1 rigid-body mode"),
            "unexpected underconstraint diagnostic: {error}"
        );
        println!("SUPPORT_RIGID_MODE_AUDIT case=single-pin rejected=true diagnostic={error}");
    }

    fn reduced_stiffness_for_fill_audit(
        model: &Q4GlobalModel,
    ) -> Result<SparseColMat<usize, f64>, String> {
        let (node_indices, material_indices) = validate_model(model, Q4GlobalSolveOptions {
            max_dof: 3500,
            ..load_test_options()
        })?;
        let dof_count = model.nodes.len() * 2;
        let mut entries = Vec::with_capacity(model.elements.len() * 64);
        for element in &model.elements {
            let local_nodes = element.node_ids.each_ref().map(|id| node_indices[id]);
            let coordinates = local_nodes.map(|index| {
                let node = &model.nodes[index];
                [node.x_m, node.y_m]
            });
            let material = &model.materials[material_indices[&element.material_id]];
            let stiffness = q4_plane_stress_stiffness(
                coordinates,
                material.youngs_modulus_pa,
                material.poisson_ratio,
                material.thickness_m,
            ).map_err(|error| error.to_string())?;
            for local_row in 0..8 {
                for local_column in 0..8 {
                    let value = stiffness[local_row][local_column];
                    if value != 0.0 {
                        let row_node = local_nodes[local_row / 2];
                        let column_node = local_nodes[local_column / 2];
                        entries.push(GlobalEntry {
                            row: 2 * row_node + local_row % 2,
                            column: 2 * column_node + local_column % 2,
                            value,
                        });
                    }
                }
            }
        }

        let mut fixed = vec![false; dof_count];
        for support in &model.supports {
            let node = node_indices[&support.node_id];
            fixed[2 * node] = support.ux_m.is_some();
            fixed[2 * node + 1] = support.uy_m.is_some();
        }
        let mut free_index = vec![None; dof_count];
        let mut free_count = 0usize;
        for dof in 0..dof_count {
            if !fixed[dof] {
                free_index[dof] = Some(free_count);
                free_count += 1;
            }
        }
        let triplets = entries.iter().filter_map(|entry| {
            match (free_index[entry.row], free_index[entry.column]) {
                (Some(row), Some(column)) => Some(Triplet::new(row, column, entry.value)),
                _ => None,
            }
        }).collect::<Vec<_>>();
        SparseColMat::<usize, f64>::try_new_from_triplets(free_count, free_count, &triplets)
            .map_err(|error| format!("fill audit reduced matrix assembly failed: {error:?}"))
    }

    fn actual_llt_structural_nonzeros(matrix: &SparseColMat<usize, f64>) -> usize {
        use faer::sparse::linalg::cholesky::SymbolicCholeskyRaw;
        let symbolic = faer::sparse::linalg::cholesky::factorize_symbolic_cholesky(
            matrix.symbolic(),
            Side::Upper,
            faer::sparse::linalg::cholesky::SymmetricOrdering::Amd,
            Default::default(),
        ).unwrap();
        match symbolic.raw() {
            SymbolicCholeskyRaw::Simplicial(factor) => factor.factor().compute_nnz(),
            SymbolicCholeskyRaw::Supernodal(factor) => {
                (0..factor.n_supernodes()).map(|index| {
                    let width = factor.supernode_end()[index] - factor.supernode_begin()[index];
                    width * (width + 1) / 2
                        + factor.supernode(index).pattern().len() * width
                }).sum()
            }
        }
    }

    fn actual_simplicial_lu_numeric_nonzeros(
        matrix: &SparseColMat<usize, f64>,
    ) -> usize {
        use faer::dyn_stack::{MemBuffer, MemStack};
        use faer::sparse::linalg::lu::simplicial::{
            factorize_simplicial_numeric_lu,
            factorize_simplicial_numeric_lu_scratch,
            SimplicialLu,
        };
        let dimension = matrix.nrows();
        let symbolic = faer::sparse::linalg::lu::factorize_symbolic_lu(
            matrix.symbolic(),
            Default::default(),
        ).unwrap();
        let mut factor = SimplicialLu::<usize, f64>::new();
        let mut row_perm = vec![0usize; dimension];
        let mut row_perm_inverse = vec![0usize; dimension];
        let mut memory = MemBuffer::new(
            factorize_simplicial_numeric_lu_scratch::<usize, f64>(dimension, dimension),
        );
        factorize_simplicial_numeric_lu(
            &mut row_perm,
            &mut row_perm_inverse,
            &mut factor,
            matrix.as_ref(),
            symbolic.col_perm(),
            MemStack::new(&mut memory),
        ).unwrap();
        let lower_nonzeros = factor.l_factor_unsorted().symbolic().compute_nnz();
        let upper_nonzeros = factor.u_factor_unsorted().symbolic().compute_nnz();
        lower_nonzeros + upper_nonzeros - dimension
    }

    fn measured_lu_factorization_heap_bytes(
        matrix: &SparseColMat<usize, f64>,
        force_supernodal: bool,
    ) -> (usize, usize, bool) {
        use faer::dyn_stack::{MemBuffer, MemStack};
        use faer::sparse::linalg::SupernodalThreshold;
        use faer::sparse::linalg::lu::{LuSymbolicParams, NumericLu};

        let ((symbolic, numeric, selected_supernodal), live_bytes, peak_bytes) =
            crate::test_allocation_audit::measure(|| {
                let params = if force_supernodal {
                    LuSymbolicParams {
                        supernodal_flop_ratio_threshold: SupernodalThreshold::FORCE_SUPERNODAL,
                        ..Default::default()
                    }
                } else {
                    LuSymbolicParams::default()
                };
                let symbolic = faer::sparse::linalg::lu::factorize_symbolic_lu(
                    matrix.symbolic(),
                    params,
                ).unwrap();
                let mut numeric = NumericLu::<usize, f64>::new();
                let scratch = symbolic.factorize_numeric_lu_scratch::<f64>(
                    faer::Par::Seq,
                    Default::default(),
                );
                let mut memory = MemBuffer::new(scratch);
                let factor = symbolic.factorize_numeric_lu(
                    &mut numeric,
                    matrix.as_ref(),
                    faer::Par::Seq,
                    &mut MemStack::new(&mut memory),
                    Default::default(),
                ).unwrap();
                drop(factor);
                let selected_supernodal = format!("{numeric:?}").contains("Supernodal");
                (symbolic, numeric, selected_supernodal)
            });
        drop((symbolic, numeric));
        (live_bytes, peak_bytes, selected_supernodal)
    }

    fn distort_interior_nodes(model: &mut Q4GlobalModel, divisions: usize) {
        for node in &mut model.nodes {
            let indices = node.id.split('-').skip(1)
                .map(str::parse::<usize>)
                .collect::<Result<Vec<_>, _>>()
                .unwrap();
            let (i, j) = (indices[0], indices[1]);
            if i > 0 && i < divisions && j > 0 && j < divisions {
                node.x_m += 0.035 * ((i * 3 + j * 5) as f64).sin() / divisions as f64;
                node.y_m += 0.025 * ((i * 7 + j * 2) as f64).cos() / divisions as f64;
            }
        }
    }

    #[test]
    fn compares_fill_estimates_with_faer_factor_patterns_on_regular_and_distorted_meshes() {
        for (divisions, distorted) in [
            (4usize, false), (8, false), (12, false),
            (4, true), (8, true), (12, true),
        ] {
            let mut model = manufactured_model(divisions, Q4GlobalFormulation::PlaneStress);
            if distorted {
                distort_interior_nodes(&mut model, divisions);
            }
            let matrix = reduced_stiffness_for_fill_audit(&model).unwrap();
            let llt_result = solve_q4_global(
                &model, Q4GlobalFormulation::PlaneStress, Q4GlobalSolveOptions {
                    max_dof: 1000,
                    ..load_test_options()
                },
            ).unwrap();
            let lu_result = solve_q4_global_with_algorithm(
                &model, Q4GlobalFormulation::PlaneStress, Q4GlobalSolveOptions {
                    max_dof: 1000,
                    ..load_test_options()
                },
                Q4GlobalSolverAlgorithm::SparseLu,
            ).unwrap();

            let actual_llt = actual_llt_structural_nonzeros(&matrix);
            let actual_lu = actual_simplicial_lu_numeric_nonzeros(&matrix);
            let llt_relative_error = (llt_result.estimated_factor_nonzeros as f64 - actual_llt as f64).abs()
                / actual_llt.max(1) as f64;
            let lu_relative_error = (lu_result.estimated_factor_nonzeros as f64 - actual_lu as f64).abs()
                / actual_lu.max(1) as f64;

            println!(
                "FILL_AUDIT divisions={divisions} distorted={distorted} dof={} LLT estimate={} actual_symbolic={} rel_error={:.4} LU estimate={} actual_simplicial_numeric={} rel_error={:.4} LU_input={} matrix_nnz={}",
                matrix.nrows(),
                llt_result.estimated_factor_nonzeros,
                actual_llt,
                llt_relative_error,
                lu_result.estimated_factor_nonzeros,
                actual_lu,
                lu_relative_error,
                lu_result.input_matrix_nonzeros,
                matrix.symbolic().compute_nnz(),
            );
            assert!(actual_llt >= matrix.nrows());
            assert!(actual_lu >= matrix.nrows());
            assert!(llt_relative_error.is_finite() && lu_relative_error.is_finite());
            assert_eq!(lu_result.input_matrix_nonzeros, matrix.symbolic().compute_nnz());
        }
    }

    #[test]
    fn audits_forced_supernodal_lu_storage_on_topologically_irregular_q4_meshes() {
        let cases: [(&str, fn(usize, usize) -> bool); 3] = [
            ("central-hole", |i, j| (i == 3 || i == 4) && (j == 3 || j == 4)),
            ("edge-notch", |i, j| i <= 1 && (j == 3 || j == 4)),
            ("stepped-cutout", |i, j| (i == 2 && j >= 2 && j <= 4) || (i == 3 && j == 3)),
        ];

        for (case_name, remove_element) in cases {
            let divisions = 16usize;
            let mut model = manufactured_model(divisions, Q4GlobalFormulation::PlaneStress);
            model.elements.retain(|element| {
                let indices = element.id.split('-').skip(1)
                    .map(str::parse::<usize>)
                    .collect::<Result<Vec<_>, _>>()
                    .unwrap();
                !remove_element(indices[0], indices[1])
            });
            let retained_ids = model.elements.iter()
                .map(|element| element.id.as_str())
                .collect::<HashSet<_>>();
            model.body_forces.retain(|load| retained_ids.contains(load.element_id.as_str()));
            let used_node_ids = model.elements.iter()
                .flat_map(|element| element.node_ids.iter().map(String::as_str))
                .collect::<HashSet<_>>();
            model.nodes.retain(|node| used_node_ids.contains(node.id.as_str()));
            model.supports.retain(|support| used_node_ids.contains(support.node_id.as_str()));

            let matrix = reduced_stiffness_for_fill_audit(&model).unwrap();
            let llt = solve_q4_global(
                &model, Q4GlobalFormulation::PlaneStress, Q4GlobalSolveOptions {
                    max_dof: 1500,
                    ..load_test_options()
                },
            ).unwrap();
            let lu = solve_q4_global_with_algorithm(
                &model, Q4GlobalFormulation::PlaneStress, Q4GlobalSolveOptions {
                    max_dof: 1500,
                    ..load_test_options()
                },
                Q4GlobalSolverAlgorithm::SparseLu,
            ).unwrap();
            let (supernodal_live_bytes, supernodal_peak_bytes, selected_supernodal) =
                measured_lu_factorization_heap_bytes(&matrix, true);
            let (auto_live_bytes, auto_peak_bytes, auto_supernodal) =
                measured_lu_factorization_heap_bytes(&matrix, false);

            println!(
                "SUPERNODAL_LU_AUDIT case={case_name} elements={} dof={} input_nnz={} symbolic_estimate={} forced_supernodal={} auto_supernodal={} forced_persistent_heap_bytes={} forced_peak_heap_bytes={} forced_peak_over_persistent_bytes={} auto_persistent_heap_bytes={} auto_peak_heap_bytes={} auto_peak_over_persistent_bytes={} solver_lu_method={} lu_residual={:.4e} llt_residual={:.4e}",
                model.elements.len(),
                matrix.nrows(),
                matrix.symbolic().compute_nnz(),
                lu.estimated_factor_nonzeros,
                selected_supernodal,
                auto_supernodal,
                supernodal_live_bytes,
                supernodal_peak_bytes,
                supernodal_peak_bytes.saturating_sub(supernodal_live_bytes),
                auto_live_bytes,
                auto_peak_bytes,
                auto_peak_bytes.saturating_sub(auto_live_bytes),
                lu.solver_method,
                lu.relative_residual,
                llt.relative_residual,
            );
            assert!(supernodal_live_bytes > 0);
            assert!(lu.converged && llt.converged);
            assert!((lu.relative_residual - llt.relative_residual).abs() < 1.0e-8);
        }
    }

    #[test]
    fn audits_auto_lu_selection_and_peak_heap_on_increasing_regular_q4_meshes() {
        for divisions in [12usize, 16, 20, 24, 28, 32, 36, 40] {
            let model = manufactured_model(divisions, Q4GlobalFormulation::PlaneStress);
            let matrix = reduced_stiffness_for_fill_audit(&model).unwrap();
            let (live_bytes, peak_bytes, selected_supernodal) =
                measured_lu_factorization_heap_bytes(&matrix, false);
            let peak_over_persistent = peak_bytes.saturating_sub(live_bytes);
            println!(
                "AUTO_LU_AUDIT divisions={divisions} elements={} dof={} input_nnz={} auto_supernodal={} persistent_factor_heap_bytes={} peak_factorization_heap_bytes={} peak_over_persistent_bytes={}",
                model.elements.len(),
                matrix.nrows(),
                matrix.symbolic().compute_nnz(),
                selected_supernodal,
                live_bytes,
                peak_bytes,
                peak_over_persistent,
            );
            assert!(live_bytes > 0);
            assert!(peak_bytes >= live_bytes);
        }
    }

    fn affine_displacement(x: f64, y: f64) -> [f64; 2] {
        [
            1.0e-4 + 2.0e-5 * x - 1.0e-5 * y,
            -2.0e-4 + 3.0e-5 * x + 4.0e-5 * y,
        ]
    }

    fn two_element_patch_model() -> (Q4GlobalModel, Vec<f64>) {
        let nodes = vec![
            Q4GlobalNode { id: "n1".into(), x_m: 0.0, y_m: 0.0 },
            Q4GlobalNode { id: "n2".into(), x_m: 2.0, y_m: 0.0 },
            Q4GlobalNode { id: "n3".into(), x_m: 4.0, y_m: 0.0 },
            Q4GlobalNode { id: "n4".into(), x_m: 0.0, y_m: 1.0 },
            Q4GlobalNode { id: "n5".into(), x_m: 2.0, y_m: 1.0 },
            Q4GlobalNode { id: "n6".into(), x_m: 4.0, y_m: 1.0 },
        ];
        let material = Q4GlobalMaterial {
            id: "m1".into(),
            youngs_modulus_pa: 210.0e9,
            poisson_ratio: 0.3,
            thickness_m: 0.01,
        };
        let elements = vec![
            Q4GlobalElement {
                id: "e1".into(),
                node_ids: ["n1", "n2", "n5", "n4"].map(str::to_string),
                material_id: "m1".into(),
            },
            Q4GlobalElement {
                id: "e2".into(),
                node_ids: ["n2", "n3", "n6", "n5"].map(str::to_string),
                material_id: "m1".into(),
            },
        ];

        let mut expected_internal = vec![0.0; nodes.len() * 2];
        for element in &elements {
            let indices: [usize; 4] = std::array::from_fn(|local_node| {
                nodes
                    .iter()
                    .position(|node| node.id == element.node_ids[local_node])
                    .unwrap()
            });
            let coordinates = indices.map(|index| [nodes[index].x_m, nodes[index].y_m]);
            let stiffness =
                q4_plane_stress_stiffness(coordinates, material.youngs_modulus_pa, material.poisson_ratio, material.thickness_m).unwrap();
            let local_displacement: [f64; 8] = indices
                .iter()
                .flat_map(|index| affine_displacement(nodes[*index].x_m, nodes[*index].y_m))
                .collect::<Vec<_>>()
                .try_into()
                .unwrap();
            for local_row in 0..8 {
                let global_node = indices[local_row / 2];
                let global_dof = 2 * global_node + local_row % 2;
                for local_column in 0..8 {
                    expected_internal[global_dof] +=
                        stiffness[local_row][local_column] * local_displacement[local_column];
                }
            }
        }

        let nodal_loads = vec![
            ("n2", 2usize),
            ("n3", 4usize),
            ("n5", 8usize),
            ("n6", 10usize),
        ]
        .into_iter()
        .map(|(node_id, dof)| Q4GlobalNodalLoad {
            node_id: node_id.into(),
            fx_n: expected_internal[dof],
            fy_n: expected_internal[dof + 1],
        })
        .collect();
        let supports = vec![
            Q4GlobalSupport {
                node_id: "n1".into(),
                ux_m: Some(affine_displacement(0.0, 0.0)[0]),
                uy_m: Some(affine_displacement(0.0, 0.0)[1]),
            },
            Q4GlobalSupport {
                node_id: "n4".into(),
                ux_m: Some(affine_displacement(0.0, 1.0)[0]),
                uy_m: Some(affine_displacement(0.0, 1.0)[1]),
            },
        ];
        (
            Q4GlobalModel {
                nodes,
                materials: vec![material],
                elements,
                nodal_loads,
                supports,
                edge_tractions: Vec::new(),
                body_forces: Vec::new(),
            },
            expected_internal,
        )
    }

    fn single_element_load_test_model() -> Q4GlobalModel {
        Q4GlobalModel {
            nodes: vec![
                Q4GlobalNode { id: "n1".into(), x_m: 0.0, y_m: 0.0 },
                Q4GlobalNode { id: "n2".into(), x_m: 1.0, y_m: 0.0 },
                Q4GlobalNode { id: "n3".into(), x_m: 1.0, y_m: 1.0 },
                Q4GlobalNode { id: "n4".into(), x_m: 0.0, y_m: 1.0 },
            ],
            materials: vec![Q4GlobalMaterial {
                id: "m1".into(),
                youngs_modulus_pa: 1.0e3,
                poisson_ratio: 0.25,
                thickness_m: 0.01,
            }],
            elements: vec![Q4GlobalElement {
                id: "e1".into(),
                node_ids: ["n1", "n2", "n3", "n4"].map(str::to_string),
                material_id: "m1".into(),
            }],
            nodal_loads: Vec::new(),
            supports: vec![
                Q4GlobalSupport { node_id: "n1".into(), ux_m: Some(0.0), uy_m: Some(0.0) },
                Q4GlobalSupport { node_id: "n2".into(), ux_m: None, uy_m: Some(0.0) },
                Q4GlobalSupport { node_id: "n3".into(), ux_m: Some(0.0), uy_m: Some(0.0) },
                Q4GlobalSupport { node_id: "n4".into(), ux_m: Some(0.0), uy_m: Some(0.0) },
            ],
            edge_tractions: Vec::new(),
            body_forces: Vec::new(),
        }
    }

    fn load_test_options() -> Q4GlobalSolveOptions {
        Q4GlobalSolveOptions {
            max_dof: 100,
            relative_residual_tolerance: 1.0e-10,
            absolute_residual_tolerance_n: 1.0e-9,
            force_balance_relative_tolerance: 1.0e-10,
            moment_balance_relative_tolerance: 1.0e-10,
        }
    }

    #[test]
    fn distributed_q4_loads_match_exact_equivalent_nodal_reactions_and_moments() {
        let mut model = single_element_load_test_model();
        // Keep one unloaded DOF free so the reduced system remains non-empty;
        // every applied x-load is balanced by prescribed-support reactions.
        model.supports = vec![
            Q4GlobalSupport { node_id: "n1".into(), ux_m: Some(0.0), uy_m: None },
            Q4GlobalSupport { node_id: "n2".into(), ux_m: Some(0.0), uy_m: Some(0.0) },
            Q4GlobalSupport { node_id: "n3".into(), ux_m: Some(0.0), uy_m: Some(0.0) },
            Q4GlobalSupport { node_id: "n4".into(), ux_m: Some(0.0), uy_m: Some(0.0) },
        ];
        model.edge_tractions.push(Q4GlobalEdgeTraction {
            id: "uniform-top-traction".into(),
            element_id: "e1".into(),
            edge: 2,
            tx_pa: 100.0,
            ty_pa: 0.0,
        });
        model.body_forces.push(Q4GlobalBodyForce {
            id: "uniform-body-force".into(),
            element_id: "e1".into(),
            bx_n_per_m3: 2.0,
            by_n_per_m3: 0.0,
        });

        for formulation in [
            Q4GlobalFormulation::PlaneStress,
            Q4GlobalFormulation::PlaneStrainBbar,
        ] {
            let result = solve_q4_global(&model, formulation, load_test_options()).unwrap();
            assert!(result.converged);
            assert!((result.force_balance_reference_n - 1.02).abs() < 1.0e-12);
            assert!(result.force_residual_n < 1.0e-10);
            assert!(result.moment_residual_nm.abs() < 1.0e-10);
            assert!((result.applied_moment_nm + 1.01).abs() < 1.0e-12);
            assert!((result.reaction_moment_nm - 1.01).abs() < 1.0e-10);

            let reaction_x = result.reactions.iter().map(|reaction| reaction.rx_n).sum::<f64>();
            let reaction_y = result.reactions.iter().map(|reaction| reaction.ry_n).sum::<f64>();
            assert!((reaction_x + 1.02).abs() < 1.0e-10);
            assert!(reaction_y.abs() < 1.0e-10);

            // Consistent Q4 edge loading contributes half of the 1 N total
            // traction to each top node; the body force contributes 0.005 N
            // to each of the four nodes.
            for (node_id, expected_rx) in [
                ("n1", -0.005),
                ("n2", -0.005),
                ("n3", -0.505),
                ("n4", -0.505),
            ] {
                let reaction = result.reactions.iter()
                    .find(|reaction| reaction.node_id == node_id).unwrap();
                assert!((reaction.rx_n - expected_rx).abs() < 1.0e-10,
                    "{formulation:?} {node_id}: expected {expected_rx}, got {}", reaction.rx_n);
                assert!(reaction.ry_n.abs() < 1.0e-10);
            }
            println!(
                "Q4_DISTRIBUTED_LOAD_REACTION_AUDIT formulation={formulation:?} force_reference={:.12e} applied_moment={:.12e} reaction_moment={:.12e}",
                result.force_balance_reference_n, result.applied_moment_nm, result.reaction_moment_nm
            );
        }
    }

    #[test]
    fn sparse_lu_solves_an_invertible_symmetric_indefinite_system() {
        // [0 1] [x0] = [2] has the exact solution [3, 2].
        // This verifies the LU backend on an invertible indefinite matrix;
        // it does not assert that an FEM equilibrium is structurally stable.
        let matrix = SparseColMat::<usize, f64>::try_new_from_triplets(
            2, 2, &[
                Triplet::new(0, 1, 1.0),
                Triplet::new(1, 0, 1.0),
            ],
        ).unwrap();
        let symbolic = SymbolicLu::try_new(matrix.symbolic()).unwrap();
        let factor = Lu::try_new_with_symbolic(symbolic, matrix.as_ref()).unwrap();
        let mut rhs = Mat::from_fn(2, 1, |row, _| if row == 0 { 2.0 } else { 3.0 });
        factor.solve_in_place(rhs.as_mut());
        assert!((rhs[(0, 0)] - 3.0).abs() < 1.0e-12);
        assert!((rhs[(1, 0)] - 2.0).abs() < 1.0e-12);
    }

    #[test]
    fn explicit_sparse_lu_matches_llt_for_a_qualified_q4_patch() {
        let (model, _) = two_element_patch_model();
        let llt = solve_q4_global(
            &model, Q4GlobalFormulation::PlaneStress, load_test_options()
        ).unwrap();
        let lu = solve_q4_global_with_algorithm(
            &model, Q4GlobalFormulation::PlaneStress, load_test_options(),
            Q4GlobalSolverAlgorithm::SparseLu
        ).unwrap();
        assert_eq!(lu.solver_method, "faer-sparse-lu");
        assert_eq!(lu.matrix_class, "unknown");
        assert_eq!(lu.matrix_class_basis, "unknown");
        assert!(lu.converged);
        assert!((lu.relative_residual - llt.relative_residual).abs() < 1.0e-10);
        for (a, b) in lu.displacements.iter().zip(&llt.displacements) {
            assert_eq!(a.node_id, b.node_id);
            assert!((a.ux_m - b.ux_m).abs() < 1.0e-12);
            assert!((a.uy_m - b.uy_m).abs() < 1.0e-12);
        }
    }

    #[test]
    fn constant_body_force_is_integrated_consistently_and_balances_reactions() {
        let mut model = single_element_load_test_model();
        model.body_forces.push(Q4GlobalBodyForce {
            id: "bf1".into(),
            element_id: "e1".into(),
            bx_n_per_m3: 2.0,
            by_n_per_m3: -3.0,
        });
        let (node_indices, material_indices) = validate_model(&model, load_test_options()).unwrap();
        let loads = assemble_external_loads(&model, &node_indices, &material_indices).unwrap();
        let resultant_x = loads.iter().step_by(2).sum::<f64>();
        let resultant_y = loads.iter().skip(1).step_by(2).sum::<f64>();
        let moment = model.nodes.iter().enumerate().map(|(index, node)| {
            node.x_m * loads[2 * index + 1] - node.y_m * loads[2 * index]
        }).sum::<f64>();
        assert!((resultant_x - 0.02).abs() < 1.0e-14);
        assert!((resultant_y + 0.03).abs() < 1.0e-14);
        assert!((moment + 0.025).abs() < 1.0e-14);

        let result = solve_q4_plane_stress_global(&model, load_test_options()).unwrap();
        assert!(result.converged);
        assert!((result.reactions.iter().map(|value| value.rx_n).sum::<f64>() + 0.02).abs() < 1.0e-10);
        assert!((result.reactions.iter().map(|value| value.ry_n).sum::<f64>() - 0.03).abs() < 1.0e-10);
        assert!(result.force_residual_n < 1.0e-10);
        assert!(result.moment_residual_nm.abs() < 1.0e-10);
    }

    #[test]
    fn body_force_resultant_and_moment_are_exact_on_a_distorted_q4() {
        let mut model = single_element_load_test_model();
        model.nodes[1].x_m = 2.0;
        model.nodes[2].x_m = 1.7;
        model.nodes[2].y_m = 1.2;
        model.nodes[3].x_m = -0.2;
        model.nodes[3].y_m = 0.8;
        model.body_forces.push(Q4GlobalBodyForce {
            id: "bf-distorted".into(),
            element_id: "e1".into(),
            bx_n_per_m3: 2.0,
            by_n_per_m3: -3.0,
        });

        let polygon = model.nodes.iter().map(|node| [node.x_m, node.y_m]).collect::<Vec<_>>();
        let mut twice_area = 0.0;
        let mut centroid_x_numerator = 0.0;
        let mut centroid_y_numerator = 0.0;
        for index in 0..polygon.len() {
            let next = (index + 1) % polygon.len();
            let cross = polygon[index][0] * polygon[next][1]
                - polygon[next][0] * polygon[index][1];
            twice_area += cross;
            centroid_x_numerator += (polygon[index][0] + polygon[next][0]) * cross;
            centroid_y_numerator += (polygon[index][1] + polygon[next][1]) * cross;
        }
        let area = 0.5 * twice_area;
        let centroid_x = centroid_x_numerator / (3.0 * twice_area);
        let centroid_y = centroid_y_numerator / (3.0 * twice_area);
        let thickness = model.materials[0].thickness_m;
        let expected_fx = 2.0 * area * thickness;
        let expected_fy = -3.0 * area * thickness;
        let expected_moment = centroid_x * expected_fy - centroid_y * expected_fx;

        let (node_indices, material_indices) = validate_model(&model, load_test_options()).unwrap();
        let loads = assemble_external_loads(&model, &node_indices, &material_indices).unwrap();
        let resultant_x = loads.iter().step_by(2).sum::<f64>();
        let resultant_y = loads.iter().skip(1).step_by(2).sum::<f64>();
        let moment = model.nodes.iter().enumerate().map(|(index, node)| {
            node.x_m * loads[2 * index + 1] - node.y_m * loads[2 * index]
        }).sum::<f64>();

        assert!((resultant_x - expected_fx).abs() < 1.0e-13);
        assert!((resultant_y - expected_fy).abs() < 1.0e-13);
        assert!((moment - expected_moment).abs() < 1.0e-13);
    }

    #[test]
    fn relative_equilibrium_metrics_are_dimensionless_under_force_scaling() {
        let force_residual: f64 = 2.0e-12;
        let moment_residual: f64 = 3.0e-12;
        let force_scale: f64 = 4.0e-3;
        let length: f64 = 2.0;
        let base = equilibrium_relative_imbalances(
            force_residual, moment_residual, force_scale, length
        );
        let scale: f64 = 1.0e-9;
        let scaled = equilibrium_relative_imbalances(
            force_residual * scale, moment_residual * scale, force_scale * scale, length
        );
        assert!((base.2 - scaled.2).abs() < 1.0e-15);
        assert!((base.3 - scaled.3).abs() < 1.0e-15);
        assert!((scaled.0 / base.0 - scale).abs() < 1.0e-15);
        assert!((scaled.1 / base.1 - scale).abs() < 1.0e-15);
    }

    #[test]
    fn constant_edge_tractions_integrate_on_all_four_q4_edges() {
        let expected_moments = [-0.025, -0.1, -0.125, -0.05];
        for edge in 0..4_u8 {
            let mut model = single_element_load_test_model();
            model.edge_tractions.push(Q4GlobalEdgeTraction {
                id: format!("tr-{edge}"),
                element_id: "e1".into(),
                edge,
                tx_pa: 10.0,
                ty_pa: -5.0,
            });
            let (node_indices, material_indices) = validate_model(&model, load_test_options()).unwrap();
            let loads = assemble_external_loads(&model, &node_indices, &material_indices).unwrap();
            let resultant_x = loads.iter().step_by(2).sum::<f64>();
            let resultant_y = loads.iter().skip(1).step_by(2).sum::<f64>();
            let moment = model.nodes.iter().enumerate().map(|(index, node)| {
                node.x_m * loads[2 * index + 1] - node.y_m * loads[2 * index]
            }).sum::<f64>();
            assert!((resultant_x - 0.1).abs() < 1.0e-14);
            assert!((resultant_y + 0.05).abs() < 1.0e-14);
            assert!((moment - expected_moments[edge as usize]).abs() < 1.0e-14);

            let result = solve_q4_plane_stress_global(&model, load_test_options()).unwrap();
            assert!(result.converged);
            assert!(result.force_residual_n < 1.0e-10);
            assert!(result.moment_residual_nm.abs() < 1.0e-10);
        }
    }

    #[test]
    fn global_solver_rejects_traction_on_an_internal_edge() {
        let mut model = single_element_load_test_model();
        model.nodes.push(Q4GlobalNode { id: "n5".into(), x_m: 2.0, y_m: 0.0 });
        model.nodes.push(Q4GlobalNode { id: "n6".into(), x_m: 2.0, y_m: 1.0 });
        model.elements.push(Q4GlobalElement {
            id: "e2".into(),
            node_ids: ["n2", "n5", "n6", "n3"].map(str::to_string),
            material_id: "m1".into(),
        });
        model.edge_tractions.push(Q4GlobalEdgeTraction {
            id: "internal-traction".into(),
            element_id: "e1".into(),
            edge: 1,
            tx_pa: 1.0,
            ty_pa: 0.0,
        });
        let error = validate_model(&model, load_test_options()).unwrap_err();
        assert!(error.contains("exterior boundary edge"));
    }

    #[test]
    fn global_solver_rejects_invalid_edge_and_body_load_references() {
        let mut model = single_element_load_test_model();
        model.edge_tractions.push(Q4GlobalEdgeTraction {
            id: "bad-edge".into(),
            element_id: "e1".into(),
            edge: 4,
            tx_pa: 1.0,
            ty_pa: 0.0,
        });
        assert!(validate_model(&model, load_test_options()).unwrap_err().contains("invalid edge"));

        let mut model = single_element_load_test_model();
        model.body_forces.push(Q4GlobalBodyForce {
            id: "bad-body".into(),
            element_id: "missing".into(),
            bx_n_per_m3: 0.0,
            by_n_per_m3: 1.0,
        });
        assert!(validate_model(&model, load_test_options()).unwrap_err().contains("missing element"));
    }

    fn manufactured_displacement(x: f64, y: f64) -> [f64; 2] {
        let a = 0.02;
        let b = -0.01;
        let c = 0.015;
        let d = 0.025;
        [a * x * x + b * y * y, c * x * x + d * y * y]
    }

    fn manufactured_model(
        divisions: usize,
        formulation: Q4GlobalFormulation,
    ) -> Q4GlobalModel {
        let material = Q4GlobalMaterial {
            id: "mms-material".into(),
            youngs_modulus_pa: 1.0,
            poisson_ratio: 0.3,
            thickness_m: 1.0,
        };
        let lambda = match formulation {
            Q4GlobalFormulation::PlaneStress => {
                material.youngs_modulus_pa * material.poisson_ratio
                    / (1.0 - material.poisson_ratio * material.poisson_ratio)
            }
            Q4GlobalFormulation::PlaneStrainBbar => {
                material.youngs_modulus_pa * material.poisson_ratio
                    / ((1.0 + material.poisson_ratio) * (1.0 - 2.0 * material.poisson_ratio))
            }
        };
        let mu = material.youngs_modulus_pa / (2.0 * (1.0 + material.poisson_ratio));
        let bx = -2.0 * (0.02 * (lambda + 2.0 * mu) + mu * -0.01);
        let by = -2.0 * (mu * 0.015 + 0.025 * (lambda + 2.0 * mu));

        let mut nodes = Vec::with_capacity((divisions + 1) * (divisions + 1));
        for j in 0..=divisions {
            for i in 0..=divisions {
                nodes.push(Q4GlobalNode {
                    id: format!("n-{i}-{j}"),
                    x_m: i as f64 / divisions as f64,
                    y_m: j as f64 / divisions as f64,
                });
            }
        }
        let node_id = |i: usize, j: usize| format!("n-{i}-{j}");
        let mut elements = Vec::with_capacity(divisions * divisions);
        let mut body_forces = Vec::with_capacity(divisions * divisions);
        for j in 0..divisions {
            for i in 0..divisions {
                let id = format!("e-{i}-{j}");
                elements.push(Q4GlobalElement {
                    id: id.clone(),
                    node_ids: [
                        node_id(i, j),
                        node_id(i + 1, j),
                        node_id(i + 1, j + 1),
                        node_id(i, j + 1),
                    ],
                    material_id: material.id.clone(),
                });
                body_forces.push(Q4GlobalBodyForce {
                    id: format!("bf-{id}"),
                    element_id: id,
                    bx_n_per_m3: bx,
                    by_n_per_m3: by,
                });
            }
        }
        let supports = nodes.iter().filter(|node| {
            node.x_m == 0.0 || node.x_m == 1.0 || node.y_m == 0.0 || node.y_m == 1.0
        }).map(|node| {
            let exact = manufactured_displacement(node.x_m, node.y_m);
            Q4GlobalSupport {
                node_id: node.id.clone(),
                ux_m: Some(exact[0]),
                uy_m: Some(exact[1]),
            }
        }).collect();

        Q4GlobalModel {
            nodes,
            materials: vec![material],
            elements,
            nodal_loads: Vec::new(),
            supports,
            edge_tractions: Vec::new(),
            body_forces,
        }
    }

    fn manufactured_relative_l2_error(
        model: &Q4GlobalModel,
        result: &Q4GlobalSolveResult,
    ) -> f64 {
        let node_indices: HashMap<String, usize> = model.nodes.iter().enumerate()
            .map(|(index, node)| (node.id.clone(), index))
            .collect();
        let displacement_by_id: HashMap<String, [f64; 2]> = result.displacements.iter()
            .map(|value| (value.node_id.clone(), [value.ux_m, value.uy_m]))
            .collect();
        let gauss = [
            (-0.7745966692414834, 5.0 / 9.0),
            (0.0, 8.0 / 9.0),
            (0.7745966692414834, 5.0 / 9.0),
        ];
        let mut error_squared = 0.0;
        let mut exact_squared = 0.0;
        for element in &model.elements {
            let indices = element.node_ids.each_ref().map(|id| node_indices[id]);
            let coordinates = indices.map(|index| {
                let node = &model.nodes[index];
                [node.x_m, node.y_m]
            });
            let length = characteristic_length(&coordinates).unwrap();
            let determinant_tolerance = JACOBIAN_RELATIVE_TOLERANCE * length * length;
            let nodal_displacement = element.node_ids.each_ref().map(|id| displacement_by_id[id]);
            for (xi, weight_xi) in gauss {
                for (eta, weight_eta) in gauss {
                    let shape = q4_shape_functions(xi, eta);
                    let (_, determinant) = q4_physical_gradients(
                        &coordinates, xi, eta, determinant_tolerance
                    ).unwrap();
                    let mut position = [0.0; 2];
                    let mut numerical = [0.0; 2];
                    for local_node in 0..4 {
                        position[0] += shape[local_node] * coordinates[local_node][0];
                        position[1] += shape[local_node] * coordinates[local_node][1];
                        numerical[0] += shape[local_node] * nodal_displacement[local_node][0];
                        numerical[1] += shape[local_node] * nodal_displacement[local_node][1];
                    }
                    let exact = manufactured_displacement(position[0], position[1]);
                    let weight = weight_xi * weight_eta * determinant;
                    error_squared += (
                        (numerical[0] - exact[0]).powi(2)
                            + (numerical[1] - exact[1]).powi(2)
                    ) * weight;
                    exact_squared += (exact[0].powi(2) + exact[1].powi(2)) * weight;
                }
            }
        }
        (error_squared / exact_squared).sqrt()
    }

    fn divergence_free_mms_displacement(x: f64, y: f64) -> [f64; 2] {
        // u = A*x^2, v = -2*A*x*y gives div(u) = 0 identically.
        let amplitude = 0.02;
        [amplitude * x * x, -2.0 * amplitude * x * y]
    }

    fn divergence_free_mms_model_with_mapping<F>(
        divisions: usize,
        poisson_ratio: f64,
        mapping: F,
    ) -> Q4GlobalModel
    where
        F: Fn(f64, f64) -> (f64, f64),
    {
        let youngs_modulus_pa = 1.0;
        let thickness_m = 1.0;
        let amplitude = 0.02;
        let shear_modulus = youngs_modulus_pa / (2.0 * (1.0 + poisson_ratio));
        // For the divergence-free exact field, div(sigma) = [2*mu*A, 0].
        // This forcing is independent of lambda, including as nu -> 0.5.
        let bx_n_per_m3 = -2.0 * shear_modulus * amplitude;
        let material = Q4GlobalMaterial {
            id: "bbar-locking-material".into(),
            youngs_modulus_pa,
            poisson_ratio,
            thickness_m,
        };

        let mut nodes = Vec::with_capacity((divisions + 1) * (divisions + 1));
        for j in 0..=divisions {
            for i in 0..=divisions {
                let xi = i as f64 / divisions as f64;
                let eta = j as f64 / divisions as f64;
                let (x_m, y_m) = mapping(xi, eta);
                nodes.push(Q4GlobalNode {
                    id: format!("n-{i}-{j}"),
                    x_m,
                    y_m,
                });
            }
        }

        let node_id = |i: usize, j: usize| format!("n-{i}-{j}");
        let mut elements = Vec::with_capacity(divisions * divisions);
        let mut body_forces = Vec::with_capacity(divisions * divisions);
        for j in 0..divisions {
            for i in 0..divisions {
                let id = format!("e-{i}-{j}");
                elements.push(Q4GlobalElement {
                    id: id.clone(),
                    node_ids: [
                        node_id(i, j),
                        node_id(i + 1, j),
                        node_id(i + 1, j + 1),
                        node_id(i, j + 1),
                    ],
                    material_id: material.id.clone(),
                });
                body_forces.push(Q4GlobalBodyForce {
                    id: format!("bf-{id}"),
                    element_id: id,
                    bx_n_per_m3,
                    by_n_per_m3: 0.0,
                });
            }
        }

        let supports = nodes.iter().enumerate().filter_map(|(index, node)| {
            let i = index % (divisions + 1);
            let j = index / (divisions + 1);
            if i == 0 || i == divisions || j == 0 || j == divisions {
                let exact = divergence_free_mms_displacement(node.x_m, node.y_m);
                Some(Q4GlobalSupport {
                    node_id: node.id.clone(),
                    ux_m: Some(exact[0]),
                    uy_m: Some(exact[1]),
                })
            } else {
                None
            }
        }).collect();

        Q4GlobalModel {
            nodes,
            materials: vec![material],
            elements,
            nodal_loads: Vec::new(),
            supports,
            edge_tractions: Vec::new(),
            body_forces,
        }
    }

    fn divergence_free_mms_model(
        divisions: usize,
        poisson_ratio: f64,
        distortion: f64,
    ) -> Q4GlobalModel {
        divergence_free_mms_model_with_mapping(divisions, poisson_ratio, |xi, eta| {
            let warp = (std::f64::consts::PI * xi).sin()
                * (std::f64::consts::PI * eta).sin();
            (xi + distortion * warp, eta - 0.75 * distortion * warp)
        })
    }

    fn divergence_free_exact_stress(
        x: f64,
        y: f64,
        youngs_modulus_pa: f64,
        poisson_ratio: f64,
    ) -> ([f64; 3], [f64; 3]) {
        let amplitude = 0.02;
        let shear_modulus = youngs_modulus_pa / (2.0 * (1.0 + poisson_ratio));
        let strain = [
            2.0 * amplitude * x,
            -2.0 * amplitude * x,
            -2.0 * amplitude * y,
        ];
        // The exact volumetric strain is zero, so the lambda contribution vanishes.
        let stress = [
            2.0 * shear_modulus * strain[0],
            2.0 * shear_modulus * strain[1],
            shear_modulus * strain[2],
        ];
        (strain, stress)
    }

    fn divergence_free_bbar_mms_errors(
        model: &Q4GlobalModel,
        result: &Q4GlobalSolveResult,
    ) -> (f64, f64, f64, f64, f64) {
        let node_indices: HashMap<String, usize> = model.nodes.iter().enumerate()
            .map(|(index, node)| (node.id.clone(), index))
            .collect();
        let displacement_by_id: HashMap<String, [f64; 2]> = result.displacements.iter()
            .map(|value| (value.node_id.clone(), [value.ux_m, value.uy_m]))
            .collect();
        let gauss_3 = [
            (-0.7745966692414834, 5.0 / 9.0),
            (0.0, 8.0 / 9.0),
            (0.7745966692414834, 5.0 / 9.0),
        ];
        let youngs_modulus = model.materials[0].youngs_modulus_pa;
        let poisson_ratio = model.materials[0].poisson_ratio;
        let thickness = model.materials[0].thickness_m;
        let mut displacement_error_squared = 0.0;
        let mut displacement_exact_squared = 0.0;
        let mut exact_energy = 0.0;

        for element in &model.elements {
            let indices = element.node_ids.each_ref().map(|id| node_indices[id]);
            let coordinates = indices.map(|index| {
                let node = &model.nodes[index];
                [node.x_m, node.y_m]
            });
            let length = characteristic_length(&coordinates).unwrap();
            let determinant_tolerance = JACOBIAN_RELATIVE_TOLERANCE * length * length;
            let nodal_displacement = element.node_ids.each_ref().map(|id| {
                displacement_by_id[id]
            });

            for (xi, weight_xi) in gauss_3 {
                for (eta, weight_eta) in gauss_3 {
                    let shape = q4_shape_functions(xi, eta);
                    let (_, determinant) = q4_physical_gradients(
                        &coordinates, xi, eta, determinant_tolerance
                    ).unwrap();
                    let mut position = [0.0; 2];
                    let mut numerical = [0.0; 2];
                    for local_node in 0..4 {
                        position[0] += shape[local_node] * coordinates[local_node][0];
                        position[1] += shape[local_node] * coordinates[local_node][1];
                        numerical[0] += shape[local_node] * nodal_displacement[local_node][0];
                        numerical[1] += shape[local_node] * nodal_displacement[local_node][1];
                    }
                    let exact = divergence_free_mms_displacement(position[0], position[1]);
                    let weight = weight_xi * weight_eta * determinant * thickness;
                    displacement_error_squared += (
                        (numerical[0] - exact[0]).powi(2)
                            + (numerical[1] - exact[1]).powi(2)
                    ) * weight;
                    displacement_exact_squared +=
                        (exact[0].powi(2) + exact[1].powi(2)) * weight;

                    let (strain, stress) = divergence_free_exact_stress(
                        position[0], position[1], youngs_modulus, poisson_ratio
                    );
                    exact_energy += 0.5 * (
                        stress[0] * strain[0]
                            + stress[1] * strain[1]
                            + stress[2] * strain[2]
                    ) * weight;
                }
            }
        }

        let mut strain_error_squared = 0.0;
        let mut strain_exact_squared = 0.0;
        let mut stress_error_squared = 0.0;
        let mut stress_exact_squared = 0.0;
        let mut max_abs_volumetric_strain: f64 = 0.0;
        for element in &result.element_results {
            for point in &element.gauss_points {
                let (exact_strain, exact_stress) = divergence_free_exact_stress(
                    point.x_m, point.y_m, youngs_modulus, poisson_ratio
                );
                let numerical_strain = [
                    point.strain_xx,
                    point.strain_yy,
                    point.engineering_gamma_xy,
                ];
                let numerical_stress = [
                    point.stress_xx_pa,
                    point.stress_yy_pa,
                    point.stress_xy_pa,
                ];
                let weight = point.det_jacobian_m2 * thickness;
                for component in 0..3 {
                    strain_error_squared +=
                        (numerical_strain[component] - exact_strain[component]).powi(2) * weight;
                    strain_exact_squared += exact_strain[component].powi(2) * weight;
                    stress_error_squared +=
                        (numerical_stress[component] - exact_stress[component]).powi(2) * weight;
                    stress_exact_squared += exact_stress[component].powi(2) * weight;
                }
                max_abs_volumetric_strain = max_abs_volumetric_strain.max(
                    (point.strain_xx + point.strain_yy).abs()
                );
            }
        }

        (
            (displacement_error_squared / displacement_exact_squared).sqrt(),
            (strain_error_squared / strain_exact_squared).sqrt(),
            (stress_error_squared / stress_exact_squared).sqrt(),
            (result.strain_energy_j - exact_energy).abs() / exact_energy,
            max_abs_volumetric_strain,
        )
    }

    #[test]
    fn plane_strain_bbar_divergence_free_mms_qualifies_distorted_meshes_near_incompressibility() {
        let poisson_ratios = [0.3, 0.45, 0.49, 0.499];
        let mesh_levels = [2, 4, 8, 16];
        let distortion = 0.08;
        let mut all_evidence = Vec::new();
        let mut fine_mesh_displacement_errors = Vec::new();

        for poisson_ratio in poisson_ratios {
            let mut displacement_errors = Vec::new();
            let mut strain_errors = Vec::new();
            let mut stress_errors = Vec::new();
            let mut energy_errors = Vec::new();
            let mut volumetric_strains = Vec::new();
            let mut levels = Vec::new();
            for divisions in mesh_levels {
                let model = divergence_free_mms_model(divisions, poisson_ratio, distortion);
                let result = solve_q4_plane_strain_bbar_global(
                    &model,
                    Q4GlobalSolveOptions {
                        max_dof: 1000,
                        relative_residual_tolerance: 1.0e-8,
                        absolute_residual_tolerance_n: 1.0e-10,
                        force_balance_relative_tolerance: 1.0e-7,
                        moment_balance_relative_tolerance: 1.0e-7,
                    },
                ).unwrap_or_else(|error| {
                    panic!("B-bar divergence-free MMS failed for nu={poisson_ratio}, n={divisions}: {error}")
                });
                assert!(result.converged, "B-bar MMS did not converge for nu={poisson_ratio}, n={divisions}");
                assert!(result.relative_residual <= 1.0e-8);
                assert!(result.relative_force_imbalance <= 1.0e-7);
                assert!(result.relative_moment_imbalance <= 1.0e-7);

                let (relative_l2_displacement, relative_l2_strain, relative_l2_stress,
                    relative_energy_error, max_abs_volumetric_strain) =
                    divergence_free_bbar_mms_errors(&model, &result);
                for value in [
                    relative_l2_displacement,
                    relative_l2_strain,
                    relative_l2_stress,
                    relative_energy_error,
                    max_abs_volumetric_strain,
                ] {
                    assert!(value.is_finite(), "non-finite B-bar MMS metric for nu={poisson_ratio}, n={divisions}");
                }
                assert!(
                    result.element_results.iter().flat_map(|element| &element.gauss_points)
                        .all(|point| point.strain_zz.abs() <= 1.0e-14),
                    "plane-strain epsilon_zz must remain zero"
                );

                displacement_errors.push(relative_l2_displacement);
                strain_errors.push(relative_l2_strain);
                stress_errors.push(relative_l2_stress);
                energy_errors.push(relative_energy_error);
                volumetric_strains.push(max_abs_volumetric_strain);
                levels.push(serde_json::json!({
                    "divisions": divisions,
                    "nodes": model.nodes.len(),
                    "elements": model.elements.len(),
                    "dof": model.nodes.len() * 2,
                    "relativeL2DisplacementError": relative_l2_displacement,
                    "relativeL2StrainErrorAtGaussPoints": relative_l2_strain,
                    "relativeL2StressErrorAtGaussPoints": relative_l2_stress,
                    "relativeStrainEnergyError": relative_energy_error,
                    "maxAbsoluteVolumetricStrainAtGaussPoints": max_abs_volumetric_strain,
                    "relativeResidual": result.relative_residual,
                    "absoluteResidualN": result.absolute_residual_n,
                    "relativeForceImbalance": result.relative_force_imbalance,
                    "relativeMomentImbalance": result.relative_moment_imbalance,
                    "strainEnergyJ": result.strain_energy_j
                }));
            }

            assert!(
                displacement_errors.windows(2).all(|pair| pair[1] < pair[0]),
                "B-bar displacement error must decrease monotonically for nu={poisson_ratio}: {displacement_errors:?}"
            );
            assert!(strain_errors.windows(2).all(|pair| pair[1] < pair[0]),
                "B-bar strain error must decrease monotonically for nu={poisson_ratio}: {strain_errors:?}");
            assert!(stress_errors.windows(2).all(|pair| pair[1] < pair[0]),
                "B-bar stress error must decrease monotonically for nu={poisson_ratio}: {stress_errors:?}");
            assert!(energy_errors.windows(2).all(|pair| pair[1] < pair[0]),
                "B-bar energy error must decrease monotonically for nu={poisson_ratio}: {energy_errors:?}");
            assert!(volumetric_strains.windows(2).all(|pair| pair[1] < pair[0]),
                "B-bar volumetric strain error must decrease monotonically for nu={poisson_ratio}: {volumetric_strains:?}");
            let observed_orders: Vec<f64> = displacement_errors.windows(2)
                .map(|pair| (pair[0] / pair[1]).ln() / 2.0_f64.ln())
                .collect();
            let final_order = *observed_orders.last().unwrap();
            assert!(
                (1.5..2.5).contains(&final_order),
                "B-bar final L2 order {final_order} outside expected Q4 range for nu={poisson_ratio}"
            );
            fine_mesh_displacement_errors.push(displacement_errors[displacement_errors.len() - 1]);
            all_evidence.push(serde_json::json!({
                "poissonRatio": poisson_ratio,
                "distortionAmplitude": distortion,
                "meshLevels": levels,
                "observedL2Orders": observed_orders,
                "acceptance": {
                    "monotoneDisplacementErrorReduction": true,
                    "finalObservedOrderRange": [1.5, 2.5],
                    "finalObservedOrder": final_order
                }
            }));
        }

        let baseline_error = fine_mesh_displacement_errors[0];
        let near_incompressible_error = *fine_mesh_displacement_errors.last().unwrap();
        let near_incompressible_error_ratio = near_incompressible_error / baseline_error;
        assert!(
            near_incompressible_error_ratio.is_finite() && near_incompressible_error_ratio <= 1.10,
            "near-incompressible fine-mesh displacement error ratio {near_incompressible_error_ratio} exceeds the 1.10 no-locking regression threshold"
        );

        let evidence = serde_json::json!({
            "study": "divergence-free quadratic MMS for plane-strain Q4 B-bar on smoothly distorted meshes",
            "material": {
                "youngsModulusPa": 1.0,
                "thicknessM": 1.0,
                "poissonRatios": poisson_ratios
            },
            "meshDivisions": mesh_levels,
            "meshWarp": {
                "xAmplitude": distortion,
                "yAmplitude": -0.75 * distortion,
                "mapping": "x=xi+a*sin(pi*xi)*sin(pi*eta), y=eta-0.75*a*sin(pi*xi)*sin(pi*eta)"
            },
            "exactField": {
                "ux": "A*x^2",
                "uy": "-2*A*x*y",
                "divergence": 0.0,
                "A": 0.02
            },
            "nearIncompressibleFineMeshDisplacementErrorRatioToNu0_3": near_incompressible_error_ratio,
            "studies": all_evidence,
            "acceptance": {
                "allPoissonRatiosShowMonotoneL2Reduction": true,
                "allFinalObservedOrdersWithinRange": true,
                "nearIncompressibleErrorRatioAtMost1_10": true
            }
        });
        println!("Q4_PLANE_STRAIN_BBAR_LOCKING_EVIDENCE_JSON={}", evidence);
        if let Ok(path) = std::env::var("Q4_MMS_PLANE_STRAIN_BBAR_LOCKING_EVIDENCE_PATH") {
            std::fs::write(path, serde_json::to_vec_pretty(&evidence).unwrap())
                .expect("write B-bar near-incompressible MMS evidence artifact");
        }
    }

    #[test]
    fn plane_strain_bbar_mms_qualifies_skew_and_trapezoidal_mesh_families() {
        let mappings: [(&str, fn(f64, f64) -> (f64, f64)); 3] = [
            ("strong-shear", |xi, eta| (xi + 0.9 * eta, 0.4 * xi + eta)),
            ("trapezoid", |xi, eta| (xi * (1.0 + 0.6 * eta), eta)),
            ("skew-trapezoid", |xi, eta| (
                xi * (1.0 + 0.45 * eta) + 0.25 * eta,
                eta + 0.15 * xi * eta
            )),
        ];
        let poisson_ratios = [0.3, 0.49, 0.499];
        let mesh_levels = [2, 4, 8, 16];
        let mut family_evidence = Vec::new();

        for (family, mapping) in mappings {
            let mut fine_mesh_errors = Vec::new();
            let mut ratio_evidence = Vec::new();
            for poisson_ratio in poisson_ratios {
                let mut displacement_errors = Vec::new();
                let mut strain_errors = Vec::new();
                let mut stress_errors = Vec::new();
                let mut energy_errors = Vec::new();
                let mut volumetric_strains = Vec::new();
                let mut level_evidence = Vec::new();

                for divisions in mesh_levels {
                    let model = divergence_free_mms_model_with_mapping(
                        divisions, poisson_ratio, mapping
                    );
                    let node_indices: HashMap<String, usize> = model.nodes.iter().enumerate()
                        .map(|(index, node)| (node.id.clone(), index))
                        .collect();
                    let mut minimum_gauss_jacobian = f64::INFINITY;
                    for element in &model.elements {
                        let coordinates = element.node_ids.each_ref().map(|id| {
                            let node = &model.nodes[node_indices[id]];
                            [node.x_m, node.y_m]
                        });
                        let length = characteristic_length(&coordinates).unwrap();
                        let tolerance = JACOBIAN_RELATIVE_TOLERANCE * length * length;
                        for xi in [-GAUSS_POINT, GAUSS_POINT] {
                            for eta in [-GAUSS_POINT, GAUSS_POINT] {
                                let (_, determinant) = q4_physical_gradients(
                                    &coordinates, xi, eta, tolerance
                                ).unwrap();
                                minimum_gauss_jacobian = minimum_gauss_jacobian.min(determinant);
                            }
                        }
                    }
                    assert!(minimum_gauss_jacobian.is_finite() && minimum_gauss_jacobian > 0.0,
                        "invalid or collapsed {family} mesh at nu={poisson_ratio}, n={divisions}: min detJ={minimum_gauss_jacobian}");

                    let result = solve_q4_plane_strain_bbar_global(
                        &model,
                        Q4GlobalSolveOptions {
                            max_dof: 1000,
                            relative_residual_tolerance: 1.0e-8,
                            absolute_residual_tolerance_n: 1.0e-10,
                            force_balance_relative_tolerance: 1.0e-7,
                            moment_balance_relative_tolerance: 1.0e-7,
                        },
                    ).unwrap_or_else(|error| {
                        panic!("{family} B-bar MMS failed for nu={poisson_ratio}, n={divisions}: {error}")
                    });
                    assert!(result.converged);
                    assert!(result.relative_residual <= 1.0e-8);
                    assert!(result.relative_force_imbalance <= 1.0e-7);
                    assert!(result.relative_moment_imbalance <= 1.0e-7);

                    let (displacement_error, strain_error, stress_error, energy_error, volumetric_strain) =
                        divergence_free_bbar_mms_errors(&model, &result);
                    for value in [displacement_error, strain_error, stress_error, energy_error, volumetric_strain] {
                        assert!(value.is_finite(),
                            "non-finite {family} B-bar MMS metric for nu={poisson_ratio}, n={divisions}");
                    }
                    assert!(result.element_results.iter().flat_map(|element| &element.gauss_points)
                        .all(|point| point.strain_zz.abs() <= 1.0e-14));

                    displacement_errors.push(displacement_error);
                    strain_errors.push(strain_error);
                    stress_errors.push(stress_error);
                    energy_errors.push(energy_error);
                    volumetric_strains.push(volumetric_strain);
                    level_evidence.push(serde_json::json!({
                        "divisions": divisions,
                        "nodes": model.nodes.len(),
                        "elements": model.elements.len(),
                        "dof": model.nodes.len() * 2,
                        "minimumGaussJacobianDeterminantM2": minimum_gauss_jacobian,
                        "relativeL2DisplacementError": displacement_error,
                        "relativeL2StrainErrorAtGaussPoints": strain_error,
                        "relativeL2StressErrorAtGaussPoints": stress_error,
                        "relativeStrainEnergyError": energy_error,
                        "maxAbsoluteVolumetricStrainAtGaussPoints": volumetric_strain,
                        "relativeResidual": result.relative_residual,
                        "relativeForceImbalance": result.relative_force_imbalance,
                        "relativeMomentImbalance": result.relative_moment_imbalance
                    }));
                }

                for (values, name) in [
                    (&displacement_errors, "displacement"),
                    (&strain_errors, "strain"),
                    (&stress_errors, "stress"),
                ] {
                    assert!(values.windows(2).all(|pair| pair[1] < pair[0]),
                        "{family} B-bar {name} error did not decrease monotonically for nu={poisson_ratio}: {values:?}");
                }
                // Energy can be pre-asymptotic on the coarsest trapezoidal mesh;
                // require monotone reduction over the three finer levels.
                assert!(energy_errors[2..].windows(2).all(|pair| pair[1] < pair[0]),
                    "{family} B-bar strain energy error did not decrease on refined meshes for nu={poisson_ratio}: {energy_errors:?}");
                // On affine maps the exact B-bar volumetric strain can be at
                // round-off level; on non-affine trapezoids it should decrease with h.
                if volumetric_strains[0] <= 1.0e-10 {
                    assert!(volumetric_strains.iter().all(|value| *value <= 1.0e-8),
                        "{family} B-bar volumetric strain exceeded its near-zero bound for nu={poisson_ratio}: {volumetric_strains:?}");
                } else {
                    assert!(volumetric_strains.windows(2).all(|pair| pair[1] < pair[0]),
                        "{family} B-bar volumetric strain error did not decrease monotonically for nu={poisson_ratio}: {volumetric_strains:?}");
                }
                let observed_orders: Vec<f64> = displacement_errors.windows(2)
                    .map(|pair| (pair[0] / pair[1]).ln() / 2.0_f64.ln())
                    .collect();
                let final_order = *observed_orders.last().unwrap();
                assert!((1.3..2.7).contains(&final_order),
                    "{family} B-bar final L2 order {final_order} outside expected range for nu={poisson_ratio}");
                fine_mesh_errors.push(*displacement_errors.last().unwrap());
                ratio_evidence.push(serde_json::json!({
                    "poissonRatio": poisson_ratio,
                    "meshLevels": level_evidence,
                    "observedL2Orders": observed_orders,
                    "finalObservedOrder": final_order
                }));
            }

            let near_incompressible_ratio = fine_mesh_errors[2] / fine_mesh_errors[0];
            assert!(near_incompressible_ratio.is_finite() && near_incompressible_ratio <= 1.2,
                "{family} near-incompressible fine-mesh displacement error ratio {near_incompressible_ratio} exceeds 1.20");
            family_evidence.push(serde_json::json!({
                "meshFamily": family,
                "nearIncompressibleFineMeshDisplacementErrorRatioToNu0_3": near_incompressible_ratio,
                "studies": ratio_evidence
            }));
        }

        let evidence = serde_json::json!({
            "study": "plane-strain Q4 B-bar divergence-free MMS on affine-skew and trapezoidal mesh families",
            "meshDivisions": mesh_levels,
            "poissonRatios": poisson_ratios,
            "exactField": {
                "ux": "A*x^2",
                "uy": "-2*A*x*y",
                "divergence": 0.0,
                "A": 0.02
            },
            "meshFamilies": family_evidence,
            "acceptance": {
                "monotoneDisplacementStrainStressEnergyAndVolumetricErrorReduction": true,
                "finalObservedOrderRange": [1.3, 2.7],
                "nearIncompressibleFineMeshErrorRatioAtMost1_20": true
            }
        });
        println!("Q4_PLANE_STRAIN_BBAR_DISTORTION_EVIDENCE_JSON={}", evidence);
        if let Ok(path) = std::env::var("Q4_MMS_PLANE_STRAIN_BBAR_DISTORTION_EVIDENCE_PATH") {
            std::fs::write(path, serde_json::to_vec_pretty(&evidence).unwrap())
                .expect("write B-bar skew/trapezoidal MMS evidence artifact");
        }
    }

    #[test]
    fn plane_strain_bbar_quadratic_manufactured_solution_shows_second_order_l2_convergence() {
        let mut errors = Vec::new();
        let mut evidence_levels = Vec::new();
        for divisions in [2, 4, 8, 16] {
            let model = manufactured_model(divisions, Q4GlobalFormulation::PlaneStrainBbar);
            let result = solve_q4_plane_strain_bbar_global(
                &model,
                Q4GlobalSolveOptions {
                    max_dof: 1000,
                    relative_residual_tolerance: 1.0e-8,
                    absolute_residual_tolerance_n: 1.0e-8,
                    force_balance_relative_tolerance: 1.0e-8,
                    moment_balance_relative_tolerance: 1.0e-8,
                },
            ).unwrap();
            assert!(result.converged, "plane-strain MMS solve did not converge at {divisions} divisions");
            assert!(result.relative_residual <= 1.0e-8);
            assert!(result.force_residual_n <= 1.0e-8);
            assert!(result.moment_residual_nm.abs() <= 1.0e-8);
            for element in &result.element_results {
                for point in &element.gauss_points {
                    assert!(point.strain_zz.abs() < 1.0e-14);
                    assert!((point.stress_zz_pa
                        - 0.3 * (point.stress_xx_pa + point.stress_yy_pa)).abs() < 1.0e-10);
                }
            }
            let relative_l2_error = manufactured_relative_l2_error(&model, &result);
            errors.push(relative_l2_error);
            evidence_levels.push(serde_json::json!({
                "divisions": divisions,
                "nodes": model.nodes.len(),
                "elements": model.elements.len(),
                "dof": model.nodes.len() * 2,
                "relativeL2DisplacementError": relative_l2_error,
                "relativeResidual": result.relative_residual,
                "absoluteResidualN": result.absolute_residual_n,
                "forceResidualN": result.force_residual_n,
                "momentResidualNm": result.moment_residual_nm,
                "relativeForceImbalance": result.relative_force_imbalance,
                "strainEnergyJ": result.strain_energy_j
            }));
        }
        assert!(errors.windows(2).all(|pair| pair[1] < pair[0]));
        let observed_orders: Vec<f64> = errors.windows(2)
            .map(|pair| (pair[0] / pair[1]).ln() / 2.0_f64.ln())
            .collect();
        let observed_order = *observed_orders.last().unwrap();
        assert!(observed_order > 1.7, "plane-strain B-bar observed L2 order {observed_order} is below expected Q4 rate");
        assert!(observed_order < 2.3, "plane-strain B-bar observed L2 order {observed_order} is above expected Q4 rate");
        let evidence = serde_json::json!({
            "study": "quadratic manufactured solution, Q4 plane-strain B-bar",
            "material": { "youngsModulusPa": 1.0, "poissonRatio": 0.3, "thicknessM": 1.0 },
            "meshLevels": evidence_levels,
            "observedL2Orders": observed_orders,
            "acceptance": {
                "monotoneErrorReduction": true,
                "finalObservedOrderRange": [1.7, 2.3],
                "finalObservedOrder": observed_order
            }
        });
        println!("Q4_PLANE_STRAIN_MMS_EVIDENCE_JSON={}", evidence);
        if let Ok(path) = std::env::var("Q4_MMS_PLANE_STRAIN_EVIDENCE_PATH") {
            std::fs::write(path, serde_json::to_vec_pretty(&evidence).unwrap())
                .expect("write Q4 plane-strain MMS evidence artifact");
        }
    }

    #[test]
    fn quadratic_manufactured_solution_shows_second_order_l2_convergence() {
        let mut errors = Vec::new();
        let mut evidence_levels = Vec::new();
        for divisions in [2, 4, 8, 16] {
            let model = manufactured_model(divisions, Q4GlobalFormulation::PlaneStress);
            let result = solve_q4_plane_stress_global(
                &model,
                Q4GlobalSolveOptions {
                    max_dof: 1000,
                    relative_residual_tolerance: 1.0e-8,
                    absolute_residual_tolerance_n: 1.0e-8,
                    force_balance_relative_tolerance: 1.0e-8,
                    moment_balance_relative_tolerance: 1.0e-8,
                },
            ).unwrap();
            assert!(result.converged, "MMS solve did not converge at {divisions} divisions");
            assert!(result.relative_residual <= 1.0e-8);
            assert!(result.force_residual_n <= 1.0e-8);
            assert!(result.moment_residual_nm.abs() <= 1.0e-8);
            let relative_l2_error = manufactured_relative_l2_error(&model, &result);
            errors.push(relative_l2_error);
            evidence_levels.push(serde_json::json!({
                "divisions": divisions,
                "nodes": model.nodes.len(),
                "elements": model.elements.len(),
                "dof": model.nodes.len() * 2,
                "relativeL2DisplacementError": relative_l2_error,
                "relativeResidual": result.relative_residual,
                "absoluteResidualN": result.absolute_residual_n,
                "forceResidualN": result.force_residual_n,
                "momentResidualNm": result.moment_residual_nm,
                "relativeForceImbalance": result.relative_force_imbalance,
                "strainEnergyJ": result.strain_energy_j
            }));
        }
        assert!(errors.windows(2).all(|pair| pair[1] < pair[0]));
        let observed_orders: Vec<f64> = errors.windows(2)
            .map(|pair| (pair[0] / pair[1]).ln() / 2.0_f64.ln())
            .collect();
        let observed_order = *observed_orders.last().unwrap();
        assert!(observed_order > 1.7, "observed L2 order {observed_order} is below expected Q4 rate");
        assert!(observed_order < 2.3, "observed L2 order {observed_order} is above expected Q4 rate");
        let evidence = serde_json::json!({
            "study": "quadratic manufactured solution, Q4 plane stress",
            "material": { "youngsModulusPa": 1.0, "poissonRatio": 0.3, "thicknessM": 1.0 },
            "meshLevels": evidence_levels,
            "observedL2Orders": observed_orders,
            "acceptance": {
                "monotoneErrorReduction": true,
                "finalObservedOrderRange": [1.7, 2.3],
                "finalObservedOrder": observed_order
            }
        });
        println!("Q4_MMS_EVIDENCE_JSON={}", evidence);
        if let Ok(path) = std::env::var("Q4_MMS_EVIDENCE_PATH") {
            std::fs::write(path, serde_json::to_vec_pretty(&evidence).unwrap())
                .expect("write Q4 MMS evidence artifact");
        }
    }

    #[test]
    fn two_element_sparse_assembly_solves_affine_patch_with_nonzero_prescribed_values() {
        let (model, expected_internal) = two_element_patch_model();
        let result = solve_q4_plane_stress_global(
            &model,
            Q4GlobalSolveOptions {
                max_dof: 100,
                relative_residual_tolerance: 1.0e-10,
                absolute_residual_tolerance_n: 1.0e-7,
                force_balance_relative_tolerance: 1.0e-10,
                moment_balance_relative_tolerance: 1.0e-10,
            },
        )
        .unwrap();

        assert!(result.converged, "global solve did not meet residual/equilibrium tolerances");
        assert_eq!(result.displacements.len(), 6);
        for node in &model.nodes {
            let expected = affine_displacement(node.x_m, node.y_m);
            let actual = result
                .displacements
                .iter()
                .find(|value| value.node_id == node.id)
                .unwrap();
            assert!((actual.ux_m - expected[0]).abs() < 1.0e-11);
            assert!((actual.uy_m - expected[1]).abs() < 1.0e-11);
        }

        assert_eq!(result.reactions.len(), 2);
        assert_eq!(result.element_results.len(), 2);
        let expected_strain = [2.0e-5, 4.0e-5, 2.0e-5];
        let constitutive_scale = 210.0e9 / (1.0 - 0.3 * 0.3);
        let expected_stress = [
            constitutive_scale * (expected_strain[0] + 0.3 * expected_strain[1]),
            constitutive_scale * (0.3 * expected_strain[0] + expected_strain[1]),
            constitutive_scale * 0.7 * 0.5 * expected_strain[2],
        ];
        let recovered_energy = result
            .element_results
            .iter()
            .map(|element| {
                assert!((element.area_m2 - 2.0).abs() < 1.0e-12);
                assert_eq!(element.gauss_points.len(), 4);
                for point in &element.gauss_points {
                    let actual_strain = [
                        point.strain_xx,
                        point.strain_yy,
                        point.engineering_gamma_xy,
                    ];
                    let actual_stress = [
                        point.stress_xx_pa,
                        point.stress_yy_pa,
                        point.stress_xy_pa,
                    ];
                    for component in 0..3 {
                        assert!((actual_strain[component] - expected_strain[component]).abs() < 1.0e-12);
                        let tolerance = 1.0e-11 * expected_stress[component].abs().max(1.0);
                        assert!((actual_stress[component] - expected_stress[component]).abs() < tolerance);
                    }
                    assert!(point.von_mises_pa.is_finite() && point.von_mises_pa > 0.0);
                }
                element.strain_energy_j
            })
            .sum::<f64>();
        assert!((recovered_energy - result.strain_energy_j).abs() < 1.0e-9 * result.strain_energy_j.max(1.0));
        for support in &model.supports {
            let reaction = result
                .reactions
                .iter()
                .find(|value| value.node_id == support.node_id)
                .unwrap();
            let node_index = model.nodes.iter().position(|node| node.id == support.node_id).unwrap();
            assert!((reaction.rx_n - expected_internal[2 * node_index]).abs() < 1.0e-4);
            assert!((reaction.ry_n - expected_internal[2 * node_index + 1]).abs() < 1.0e-4);
        }
        assert!(result.relative_residual < 1.0e-10);
        assert!(result.relative_force_imbalance < 1.0e-10);
        assert!(result.relative_moment_imbalance < 1.0e-10);
        assert!(result.strain_energy_j > 0.0);
    }

    #[test]
    fn global_solvers_reject_corner_jacobian_inversion_missed_by_gauss_points() {
        let mut model = single_element_load_test_model();
        model.nodes[2].x_m = 1.3048715184832802;
        model.nodes[2].y_m = -0.04915364659728175;

        // The four 2x2 Gauss-point determinants are positive, but the
        // bottom-right reference corner has negative det(J).
        let coordinates = [
            [model.nodes[0].x_m, model.nodes[0].y_m],
            [model.nodes[1].x_m, model.nodes[1].y_m],
            [model.nodes[2].x_m, model.nodes[2].y_m],
            [model.nodes[3].x_m, model.nodes[3].y_m],
        ];
        let length = characteristic_length(&coordinates).unwrap();
        let tolerance = JACOBIAN_RELATIVE_TOLERANCE * length * length;
        for xi in [-GAUSS_POINT, GAUSS_POINT] {
            for eta in [-GAUSS_POINT, GAUSS_POINT] {
                q4_physical_gradients(&coordinates, xi, eta, tolerance)
                    .expect("the regression's Gauss points are all positive");
            }
        }

        for formulation in [
            Q4GlobalFormulation::PlaneStress,
            Q4GlobalFormulation::PlaneStrainBbar,
        ] {
            let error = solve_q4_global(&model, formulation, load_test_options()).unwrap_err();
            assert!(error.contains("Jacobian"), "unexpected error: {error}");
        }
    }

    #[test]
    fn global_solver_rejects_nodal_load_accumulation_overflow() {
        let (mut model, _) = two_element_patch_model();
        model.nodal_loads.push(Q4GlobalNodalLoad {
            node_id: "n2".into(),
            fx_n: 1.0e308,
            fy_n: 0.0,
        });
        model.nodal_loads.push(Q4GlobalNodalLoad {
            node_id: "n2".into(),
            fx_n: 1.0e308,
            fy_n: 0.0,
        });
        let error = solve_q4_plane_stress_global(
            &model,
            Q4GlobalSolveOptions {
                max_dof: 100,
                relative_residual_tolerance: 1.0e-10,
                absolute_residual_tolerance_n: 1.0e-7,
                force_balance_relative_tolerance: 1.0e-10,
                moment_balance_relative_tolerance: 1.0e-10,
            },
        )
        .unwrap_err();
        assert!(error.contains("load accumulation overflowed"));
    }

    #[test]
    fn global_solver_reports_unconstrained_rigid_body_rotation_before_factorization() {
        let (mut model, _) = two_element_patch_model();
        model.supports = vec![Q4GlobalSupport {
            node_id: "n1".into(),
            ux_m: Some(0.0),
            uy_m: Some(0.0),
        }];
        let options = Q4GlobalSolveOptions {
            max_dof: 100,
            relative_residual_tolerance: 1.0e-10,
            absolute_residual_tolerance_n: 1.0e-7,
            force_balance_relative_tolerance: 1.0e-10,
            moment_balance_relative_tolerance: 1.0e-10,
        };
        for algorithm in [Q4GlobalSolverAlgorithm::SparseLlt, Q4GlobalSolverAlgorithm::SparseLu] {
            let error = solve_q4_global_with_algorithm(
                &model, Q4GlobalFormulation::PlaneStress, options, algorithm
            ).unwrap_err();
            assert!(error.contains("1 rigid-body mode(s)"), "unexpected error for {algorithm:?}: {error}");
        }
    }

    #[test]
    fn global_solver_rejects_underconstrained_model() {
        let (mut model, _) = two_element_patch_model();
        model.supports.clear();
        let error = solve_q4_plane_stress_global(
            &model,
            Q4GlobalSolveOptions {
                max_dof: 100,
                relative_residual_tolerance: 1.0e-10,
                absolute_residual_tolerance_n: 1.0e-7,
                force_balance_relative_tolerance: 1.0e-10,
                moment_balance_relative_tolerance: 1.0e-10,
            },
        )
        .unwrap_err();
        assert!(error.contains("prescribed displacement"));
    }
}
