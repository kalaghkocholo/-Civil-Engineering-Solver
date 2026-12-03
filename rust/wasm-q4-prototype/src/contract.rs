//! Contract-v1 JSON boundary for the experimental Rust Q4 2D linear-static engine.
//!
//! The adapter supports standard Q4 plane stress and B-bar plane strain,
//! including nodal loads, exterior-edge tractions, element body forces and
//! prescribed nodal displacements. Unsupported contract features are rejected
//! explicitly rather than silently ignored.

use serde::{Deserialize, Deserializer};
use serde_json::{json, Map, Value};

const MAX_SOLVER_WORKING_SET_BYTES: u64 = 384 * 1024 * 1024;
use wasm_bindgen::prelude::*;

use crate::q4_global::{
    solve_q4_global_with_algorithm, Q4GlobalSolverAlgorithm, Q4GlobalFormulation, Q4GlobalElement, Q4GlobalMaterial, Q4GlobalModel,
    Q4GlobalNodalLoad, Q4GlobalNode, Q4GlobalSolveOptions, Q4GlobalSupport,
    Q4GlobalEdgeTraction, Q4GlobalBodyForce,
};

const ENGINE_ID: &str = "rust-faer-q4";
const ENGINE_VERSION: &str = "0.1.0";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ContractRequest {
    request_id: String,
    model: ContractModelEnvelope,
    quantities: Vec<String>,
    tolerances: ContractTolerances,
    resource_limits: ContractResourceLimits,
    #[serde(default)]
    solver_preferences: Option<ContractSolverPreferences>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ContractModelEnvelope {
    contract_version: u32,
    model_id: String,
    units: String,
    analysis: ContractAnalysis,
    model: ContractQ4Model,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ContractAnalysis {
    #[serde(rename = "type")]
    analysis_type: String,
    element_family: String,
    formulation: String,
    #[serde(default)]
    element_formulation: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ContractQ4Model {
    nodes: Vec<ContractNode>,
    materials: Vec<ContractMaterial>,
    elements: Vec<ContractElement>,
    loads: Vec<ContractLoad>,
    supports: Vec<ContractSupport>,
    #[serde(default)]
    edge_tractions: Vec<ContractEdgeTraction>,
    #[serde(default)]
    body_forces: Vec<ContractBodyForce>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ContractEdgeTraction {
    id: String,
    element: String,
    edge: u8,
    tx: f64,
    ty: f64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ContractBodyForce {
    id: String,
    element: String,
    bx: f64,
    by: f64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ContractNode {
    id: String,
    x: f64,
    y: f64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ContractMaterial {
    id: String,
    #[serde(rename = "E")]
    youngs_modulus_pa: f64,
    nu: f64,
    thickness: f64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ContractElement {
    id: String,
    nodes: [String; 4],
    material: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ContractLoad {
    node: String,
    fx: f64,
    fy: f64,
}

fn deserialize_required_option<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ContractSupport {
    node: String,
    #[serde(deserialize_with = "deserialize_required_option")]
    ux: Option<f64>,
    #[serde(deserialize_with = "deserialize_required_option")]
    uy: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ContractTolerances {
    relative_residual: f64,
    #[serde(default)]
    absolute_residual: Option<f64>,
    force_balance_relative: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ContractResourceLimits {
    max_dof: usize,
    #[serde(default)]
    max_runtime_ms: Option<u64>,
    #[serde(default)]
    max_memory_bytes: Option<u64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ContractSolverPreferences {
    algorithm: String,
    #[serde(default)]
    ordering: Option<String>,
}

fn envelope(
    request_id: &str,
    model_id: &str,
    status: &str,
    diagnostics: Vec<Value>,
    results: Option<Value>,
) -> Value {
    let mut value = json!({
        "contractVersion": 1,
        "requestId": request_id,
        "modelId": model_id,
        "engine": { "engineId": ENGINE_ID, "engineVersion": ENGINE_VERSION },
        "status": status,
        "diagnostics": diagnostics
    });
    if let Some(results) = results {
        value["results"] = results;
    }
    value
}

fn failure(
    request_id: &str,
    model_id: &str,
    status: &str,
    code: &str,
    message: impl Into<String>,
) -> Value {
    envelope(
        request_id,
        model_id,
        status,
        vec![json!({
            "code": code,
            "severity": "error",
            "message": message.into()
        })],
        None,
    )
}

#[cfg(target_arch = "wasm32")]
fn start_clock() -> f64 {
    js_sys::Date::now()
}

#[cfg(not(target_arch = "wasm32"))]
fn start_clock() -> std::time::Instant {
    std::time::Instant::now()
}

#[cfg(target_arch = "wasm32")]
fn elapsed_ms(started: f64) -> f64 {
    (js_sys::Date::now() - started).max(0.0)
}

#[cfg(not(target_arch = "wasm32"))]
fn elapsed_ms(started: std::time::Instant) -> f64 {
    started.elapsed().as_secs_f64() * 1000.0
}

fn estimate_q4_solver_memory_bytes(
    node_count: usize,
    element_count: usize,
    algorithm: Q4GlobalSolverAlgorithm,
) -> Option<u64> {
    // Algorithm-aware conservative preflight: LLT uses an upper-triangle fill
    // allowance; general sparse LU uses a full-matrix allowance. Both include
    // assembly and linear result storage. This is not a hard process-memory cap.
    let dof_count = (node_count as u128).checked_mul(2)?;
    let factor_entries = match algorithm {
        Q4GlobalSolverAlgorithm::SparseLlt =>
            dof_count.checked_mul(dof_count.checked_add(1)?)?.checked_div(2)?,
        Q4GlobalSolverAlgorithm::SparseLu => dof_count.checked_mul(dof_count)?,
    };
    let factor_bytes = factor_entries.checked_mul(32)?;
    let assembly_bytes = (element_count as u128).checked_mul(64)?.checked_mul(64)?;
    let dof_bytes = dof_count.checked_mul(256)?;
    let node_bytes = (node_count as u128).checked_mul(512)?;
    let element_bytes = (element_count as u128).checked_mul(1024)?;
    let total = 1_048_576u128
        .checked_add(factor_bytes)?
        .checked_add(assembly_bytes)?
        .checked_add(dof_bytes)?
        .checked_add(node_bytes)?
        .checked_add(element_bytes)?;
    u64::try_from(total).ok()
}

fn execute_contract_request(request: ContractRequest) -> Value {
    let request_id = request.request_id.as_str();
    let model_id = request.model.model_id.as_str();

    if request_id.trim().is_empty() || model_id.trim().is_empty() {
        return failure(request_id, model_id, "failed", "invalid-envelope-id",
            "requestId and modelId must be non-empty strings.");
    }
    if request.model.contract_version != 1 || request.model.units != "SI" {
        return failure(request_id, model_id, "failed", "unsupported-contract",
            "The Rust Q4 adapter requires contractVersion 1 and SI units.");
    }
    if request.model.analysis.analysis_type != "linear-static"
        || request.model.analysis.element_family != "q4-2d"
        || !matches!(request.model.analysis.formulation.as_str(), "plane-stress" | "plane-strain")
    {
        return failure(request_id, model_id, "failed", "unsupported-analysis",
            "The Rust Q4 adapter supports linear-static q4-2d plane-stress and plane-strain analysis.");
    }
    let formulation = match request.model.analysis.formulation.as_str() {
        "plane-stress" => Q4GlobalFormulation::PlaneStress,
        "plane-strain" => Q4GlobalFormulation::PlaneStrainBbar,
        _ => unreachable!("analysis formulation was validated above"),
    };
    match (formulation, request.model.analysis.element_formulation.as_deref()) {
        (Q4GlobalFormulation::PlaneStress, None)
        | (Q4GlobalFormulation::PlaneStress, Some("standard"))
        | (Q4GlobalFormulation::PlaneStress, Some("auto"))
        | (Q4GlobalFormulation::PlaneStrainBbar, Some("bbar")) => {}
        (Q4GlobalFormulation::PlaneStrainBbar, _) => {
            return failure(request_id, model_id, "failed", "unsupported-element-formulation",
                "Rust plane-strain Q4 uses the B-bar formulation; set elementFormulation to 'bbar' explicitly.");
        }
        (Q4GlobalFormulation::PlaneStress, Some(value)) => {
            return failure(request_id, model_id, "failed", "unsupported-element-formulation",
                format!("Rust plane-stress Q4 supports standard or auto; received {value}."));
        }
    }
    let mut unique_quantities = std::collections::HashSet::with_capacity(request.quantities.len());
    if request.quantities.is_empty()
        || request.quantities.iter().any(|quantity| {
            !matches!(
                quantity.as_str(),
                "displacement" | "reaction" | "stress" | "strain" | "strain-energy" | "equilibrium"
            ) || !unique_quantities.insert(quantity.as_str())
        })
    {
        return failure(request_id, model_id, "failed", "invalid-quantities",
            "Contract-v1 quantities must be non-empty, unique and supported.");
    }
    if !request.tolerances.relative_residual.is_finite()
        || request.tolerances.relative_residual <= 0.0
        || request.tolerances.relative_residual >= 1.0
        || !request.tolerances.force_balance_relative.is_finite()
        || request.tolerances.force_balance_relative <= 0.0
        || request.tolerances.force_balance_relative >= 1.0
        || request.tolerances.absolute_residual
            .is_some_and(|value| !value.is_finite() || value <= 0.0)
    {
        return failure(request_id, model_id, "failed", "invalid-tolerances",
            "Relative residual and force-balance tolerances must be in (0, 1); absolute residual tolerance must be finite and positive.");
    }
    let solver_algorithm = match request.solver_preferences.as_ref()
        .map(|preferences| preferences.algorithm.as_str())
        .unwrap_or("automatic")
    {
        "automatic" | "sparse-direct" => Q4GlobalSolverAlgorithm::SparseLlt,
        "sparse-direct-lu" => Q4GlobalSolverAlgorithm::SparseLu,
        received => return failure(request_id, model_id, "failed", "unsupported-solver-preference",
            format!("The Rust Q4 engine supports automatic, sparse-direct (LLT) or explicit sparse-direct-lu; received {received}.")),
    };
    if let Some(preferences) = request.solver_preferences.as_ref() {
        if let Some(ordering) = preferences.ordering.as_deref() {
            return failure(request_id, model_id, "failed", "unsupported-ordering",
                format!("The Rust Q4 engine does not expose an ordering override; received {ordering}."));
        }
    }
    if request.resource_limits.max_runtime_ms == Some(0)
        || request.resource_limits.max_memory_bytes == Some(0)
    {
        return failure(request_id, model_id, "failed", "invalid-resource-limits",
            "maxRuntimeMs and maxMemoryBytes must be positive when supplied.");
    }

    let dof_count = match request.model.model.nodes.len().checked_mul(2) {
        Some(value) => value,
        None => return failure(request_id, model_id, "resource-limit", "dof-count-overflow",
            "The model degree-of-freedom count overflowed the supported integer range."),
    };
    if request.resource_limits.max_dof == 0 || dof_count > request.resource_limits.max_dof {
        return failure(request_id, model_id, "resource-limit", "max-dof-exceeded",
            format!("The model requires {dof_count} DOFs; maxDof is {}.", request.resource_limits.max_dof));
    }

    let estimated_memory_bytes = match estimate_q4_solver_memory_bytes(
        request.model.model.nodes.len(),
        request.model.model.elements.len(),
        solver_algorithm,
    ) {
        Some(value) => value,
        None => return failure(request_id, model_id, "resource-limit", "memory-estimate-overflow",
            "The conservative Q4 solver memory estimate overflowed the supported integer range."),
    };
    if estimated_memory_bytes > MAX_SOLVER_WORKING_SET_BYTES {
        return failure(request_id, model_id, "resource-limit", "wasm-memory-ceiling-exceeded",
            format!("The estimated Q4 working set is {estimated_memory_bytes} bytes, above the engine ceiling of {MAX_SOLVER_WORKING_SET_BYTES} bytes enforced by the 512 MiB WebAssembly memory maximum."));
    }
    if request.resource_limits.max_memory_bytes
        .is_some_and(|budget| estimated_memory_bytes > budget)
    {
        let budget = request.resource_limits.max_memory_bytes.unwrap();
        return failure(request_id, model_id, "resource-limit", "memory-budget-exceeded",
            format!("The conservative solver working-set estimate is {estimated_memory_bytes} bytes, exceeding maxMemoryBytes {budget}; the solve was not started."));
    }

    let model = Q4GlobalModel {
        nodes: request.model.model.nodes.into_iter().map(|node| Q4GlobalNode {
            id: node.id, x_m: node.x, y_m: node.y
        }).collect(),
        materials: request.model.model.materials.into_iter().map(|material| Q4GlobalMaterial {
            id: material.id,
            youngs_modulus_pa: material.youngs_modulus_pa,
            poisson_ratio: material.nu,
            thickness_m: material.thickness,
        }).collect(),
        elements: request.model.model.elements.into_iter().map(|element| Q4GlobalElement {
            id: element.id, node_ids: element.nodes, material_id: element.material
        }).collect(),
        nodal_loads: request.model.model.loads.into_iter().map(|load| Q4GlobalNodalLoad {
            node_id: load.node, fx_n: load.fx, fy_n: load.fy
        }).collect(),
        supports: request.model.model.supports.into_iter().map(|support| Q4GlobalSupport {
            node_id: support.node, ux_m: support.ux, uy_m: support.uy
        }).collect(),
        edge_tractions: request.model.model.edge_tractions.into_iter().map(|traction| Q4GlobalEdgeTraction {
            id: traction.id,
            element_id: traction.element,
            edge: traction.edge,
            tx_pa: traction.tx,
            ty_pa: traction.ty,
        }).collect(),
        body_forces: request.model.model.body_forces.into_iter().map(|body| Q4GlobalBodyForce {
            id: body.id,
            element_id: body.element,
            bx_n_per_m3: body.bx,
            by_n_per_m3: body.by,
        }).collect(),
    };

    let absolute_tolerance = request.tolerances.absolute_residual.unwrap_or(1.0e-8);
    let options = Q4GlobalSolveOptions {
        max_dof: request.resource_limits.max_dof,
        relative_residual_tolerance: request.tolerances.relative_residual,
        absolute_residual_tolerance_n: absolute_tolerance,
        force_balance_relative_tolerance: request.tolerances.force_balance_relative,
        moment_balance_relative_tolerance: request.tolerances.force_balance_relative,
    };

    let started = start_clock();
    let solved = match solve_q4_global_with_algorithm(&model, formulation, options, solver_algorithm) {
        Ok(result) => result,
        Err(message) => return failure(request_id, model_id, "failed", "q4-solve-failed", message),
    };
    let runtime_ms = elapsed_ms(started);
    if !runtime_ms.is_finite() {
        return failure(request_id, model_id, "failed", "invalid-runtime", "The runtime clock returned a non-finite value.");
    }

    if request.resource_limits.max_runtime_ms
        .is_some_and(|budget| runtime_ms > budget as f64)
    {
        let budget = request.resource_limits.max_runtime_ms.unwrap();
        return failure(request_id, model_id, "resource-limit", "runtime-budget-exceeded",
            format!("The solve completed after {runtime_ms:.3} ms, exceeding maxRuntimeMs {budget}; the result was not accepted."));
    }

    let mut result_data = Map::new();
    result_data.insert(
        "elementFormulation".to_string(),
        json!(match formulation {
            Q4GlobalFormulation::PlaneStress => "standard",
            Q4GlobalFormulation::PlaneStrainBbar => "bbar",
        }),
    );
    if request.quantities.iter().any(|quantity| quantity == "displacement") {
        result_data.insert("displacements".to_string(), json!(
            solved.displacements.iter().map(|value| json!({
                "entityId": value.node_id, "ux": value.ux_m, "uy": value.uy_m
            })).collect::<Vec<_>>()
        ));
    }
    if request.quantities.iter().any(|quantity| quantity == "reaction") {
        result_data.insert("reactions".to_string(), json!(
            solved.reactions.iter().map(|value| json!({
                "entityId": value.node_id, "rx": value.rx_n, "ry": value.ry_n
            })).collect::<Vec<_>>()
        ));
    }
    if request.quantities.iter().any(|quantity| quantity == "stress") {
        result_data.insert("stresses".to_string(), json!(
            solved.element_results.iter().flat_map(|element| {
                element.gauss_points.iter().map(move |point| json!({
                    "entityId": element.element_id,
                    "location": "gauss-point",
                    "position": { "x": point.x_m, "y": point.y_m },
                    "components": {
                        "xx": point.stress_xx_pa, "yy": point.stress_yy_pa,
                        "zz": point.stress_zz_pa, "xy": point.stress_xy_pa
                    }
                }))
            }).collect::<Vec<_>>()
        ));
    }
    if request.quantities.iter().any(|quantity| quantity == "strain") {
        result_data.insert("strains".to_string(), json!(
            solved.element_results.iter().flat_map(|element| {
                element.gauss_points.iter().map(move |point| json!({
                    "entityId": element.element_id,
                    "location": "gauss-point",
                    "components": {
                        "xx": point.strain_xx, "yy": point.strain_yy,
                        "zz": point.strain_zz, "xy": point.engineering_gamma_xy
                    }
                }))
            }).collect::<Vec<_>>()
        ));
    }
    if request.quantities.iter().any(|quantity| quantity == "stress" || quantity == "strain") {
        result_data.insert("elementResults".to_string(), json!(
            solved.element_results.iter().map(|element| json!({
                "entityId": element.element_id,
                "measure": element.area_m2,
                "integrationPoints": element.gauss_points.iter().map(|point| json!({
                    "naturalCoordinates": { "xi": point.xi, "eta": point.eta },
                    "jacobianDeterminant": point.det_jacobian_m2,
                    "position": { "x": point.x_m, "y": point.y_m },
                    "stress": {
                        "xx": point.stress_xx_pa, "yy": point.stress_yy_pa,
                        "zz": point.stress_zz_pa, "xy": point.stress_xy_pa
                    },
                    "strain": {
                        "xx": point.strain_xx, "yy": point.strain_yy,
                        "zz": point.strain_zz, "xy": point.engineering_gamma_xy
                    },
                    "equivalentStress": point.von_mises_pa
                })).collect::<Vec<_>>()
            })).collect::<Vec<_>>()
        ));
    }
    if request.quantities.iter().any(|quantity| quantity == "strain-energy") {
        result_data.insert("strainEnergyJ".to_string(), json!(solved.strain_energy_j));
    }
    if request.quantities.iter().any(|quantity| quantity == "equilibrium") {
        result_data.insert("equilibrium".to_string(), json!({
            "forceResidualN": solved.force_residual_n,
            "forceBalanceReferenceN": solved.force_balance_reference_n,
            "forceResidualComponentsN": {
                "x": solved.force_residual_components_n[0],
                "y": solved.force_residual_components_n[1]
            },
            "momentResidualNm": solved.moment_residual_nm,
            "momentBalanceReferenceNm": solved.moment_balance_reference_nm,
            "momentBalance": {
                "appliedMomentNm": solved.applied_moment_nm,
                "nodalResidualMomentNm": solved.reaction_moment_nm,
                "residualNm": solved.moment_residual_nm
            },
            "relativeForceImbalance": solved.relative_force_imbalance,
            "relativeMomentImbalance": solved.relative_moment_imbalance
        }));
    }

    let mut solver_diagnostics = json!({
        "matrixClass": solved.matrix_class,
        "matrixClassBasis": solved.matrix_class_basis,
        "method": solved.solver_method,
        "relativeResidual": solved.relative_residual,
        "absoluteResidual": solved.absolute_residual_n,
        "runtimeMs": runtime_ms,
        "estimatedMemoryBytes": estimated_memory_bytes,
        "memoryEstimateMethod": "conservative-q4-preflight-estimate-v2",
        "estimatedFactorNonzeros": solved.estimated_factor_nonzeros,
        "inputMatrixNonzeros": solved.input_matrix_nonzeros,
        "estimatedFillRatio": solved.estimated_fill_ratio,
        "fillEstimateMethod": solved.fill_estimate_method,
        "conditionEstimate1": solved.condition_estimate_1,
        "conditionEstimateMethod": solved.condition_estimate_method,
        "converged": solved.converged
    });
    if !solved.converged {
        solver_diagnostics["stopReason"] = json!("residual-or-equilibrium-tolerance");
    }
    result_data.insert("solverDiagnostics".to_string(), solver_diagnostics);

    let mut diagnostics = Vec::new();
    if solved.condition_estimate_1.is_some_and(|estimate| estimate >= 1.0e12) {
        diagnostics.push(json!({
            "code": "high-condition-estimate",
            "severity": "warning",
            "message": "The iterative 1-norm condition estimate is at least 1e12. The linear system may be strongly ill-conditioned; review scaling, mesh quality, material contrast and support constraints. This estimate is diagnostic, not a rigorous bound or a structural-stability certificate."
        }));
    }
    if solved.solver_method == "faer-sparse-lu" {
        diagnostics.push(json!({
            "code": "general-sparse-lu-used",
            "severity": "warning",
            "message": "Sparse LU solved the reduced system, but this factorization does not establish positive definiteness or structural stability. Review supports, mechanisms, conditioning and intended-use qualification."
        }));
    }
    if request.model.analysis.element_formulation.as_deref() == Some("auto") {
        diagnostics.push(json!({
            "code": "automatic-formulation-resolved",
            "severity": "info",
            "message": "The experimental Rust engine resolved auto to the standard Q4 formulation."
        }));
    }
    if !solved.converged {
        diagnostics.push(json!({
            "code": "numerical-tolerance-not-met",
            "severity": "error",
            "message": "The solve completed but residual or global equilibrium diagnostics exceeded the requested tolerances."
        }));
    }

    let status = if solved.converged { "completed" } else { "failed" };

    envelope(
        request_id,
        model_id,
        status,
        diagnostics,
        Some(Value::Object(result_data)),
    )
}

/// Execute a contract-v1 JSON request for plane-stress or plane-strain Q4.
#[wasm_bindgen]
pub fn solve_q4_contract(request_json: &str) -> Result<String, JsValue> {
    let request: ContractRequest = serde_json::from_str(request_json)
        .map_err(|error| JsValue::from_str(&format!("invalid solver request JSON: {error}")))?;
    let result = execute_contract_request(request);
    serde_json::to_string(&result)
        .map_err(|error| JsValue::from_str(&format!("failed to serialize solver result: {error}")))
}

/// Backward-compatible plane-stress-only export retained for earlier callers.
#[wasm_bindgen]
pub fn solve_q4_plane_stress_contract(request_json: &str) -> Result<String, JsValue> {
    let request: ContractRequest = serde_json::from_str(request_json)
        .map_err(|error| JsValue::from_str(&format!("invalid solver request JSON: {error}")))?;
    if request.model.analysis.formulation != "plane-stress" {
        return Err(JsValue::from_str("solve_q4_plane_stress_contract accepts plane-stress requests only; use solve_q4_contract for plane strain."));
    }
    let result = execute_contract_request(request);
    serde_json::to_string(&result)
        .map_err(|error| JsValue::from_str(&format!("failed to serialize solver result: {error}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid_request_json() -> Value {
        json!({
            "requestId": "rust-q4-contract-test",
            "model": {
                "contractVersion": 1,
                "modelId": "single-q4-tension",
                "units": "SI",
                "analysis": {
                    "type": "linear-static",
                    "elementFamily": "q4-2d",
                    "formulation": "plane-stress",
                    "elementFormulation": "standard"
                },
                "model": {
                    "nodes": [
                        { "id": "n1", "x": 0.0, "y": 0.0 },
                        { "id": "n2", "x": 1.0, "y": 0.0 },
                        { "id": "n3", "x": 1.0, "y": 1.0 },
                        { "id": "n4", "x": 0.0, "y": 1.0 }
                    ],
                    "materials": [
                        { "id": "steel", "E": 210000000000.0, "nu": 0.3, "thickness": 0.01 }
                    ],
                    "elements": [
                        { "id": "e1", "nodes": ["n1", "n2", "n3", "n4"], "material": "steel" }
                    ],
                    "loads": [
                        { "node": "n2", "fx": 105000.0, "fy": 0.0 },
                        { "node": "n3", "fx": 105000.0, "fy": 0.0 }
                    ],
                    "supports": [
                        { "node": "n1", "ux": 0.0, "uy": 0.0 },
                        { "node": "n4", "ux": 0.0, "uy": -0.00003 }
                    ]
                }
            },
            "quantities": ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
            "tolerances": {
                "relativeResidual": 1.0e-10,
                "absoluteResidual": 1.0e-7,
                "forceBalanceRelative": 1.0e-10
            },
            "resourceLimits": { "maxDof": 100 },
            "solverPreferences": { "algorithm": "sparse-direct" }
        })
    }

    fn valid_request() -> ContractRequest {
        serde_json::from_value(valid_request_json()).unwrap()
    }

    #[test]
    fn contract_v1_adapter_returns_a_complete_q4_result_envelope() {
        let response = execute_contract_request(valid_request());
        assert_eq!(response["contractVersion"], 1);
        assert_eq!(response["requestId"], "rust-q4-contract-test");
        assert_eq!(response["modelId"], "single-q4-tension");
        assert_eq!(response["engine"]["engineId"], ENGINE_ID);
        assert_eq!(response["status"], "completed");
        let displacements = response["results"]["displacements"].as_array().unwrap();
        assert_eq!(displacements.len(), 4);
        let right_bottom = displacements.iter().find(|value| value["entityId"] == "n2").unwrap();
        let right_top = displacements.iter().find(|value| value["entityId"] == "n3").unwrap();
        assert!((right_bottom["ux"].as_f64().unwrap() - 1.0e-4).abs() < 1.0e-12);
        assert!(right_bottom["uy"].as_f64().unwrap().abs() < 1.0e-12);
        assert!((right_top["ux"].as_f64().unwrap() - 1.0e-4).abs() < 1.0e-12);
        assert!((right_top["uy"].as_f64().unwrap() + 3.0e-5).abs() < 1.0e-12);
        assert_eq!(response["results"]["reactions"].as_array().unwrap().len(), 2);
        assert_eq!(response["results"]["stresses"].as_array().unwrap().len(), 4);
        for stress in response["results"]["stresses"].as_array().unwrap() {
            assert!((stress["components"]["xx"].as_f64().unwrap() - 21.0e6).abs() < 1.0e-4);
            assert!(stress["components"]["yy"].as_f64().unwrap().abs() < 1.0e-4);
            assert!(stress["components"]["xy"].as_f64().unwrap().abs() < 1.0e-4);
        }
        assert_eq!(response["results"]["strains"].as_array().unwrap().len(), 4);
        assert_eq!(response["results"]["elementResults"][0]["integrationPoints"].as_array().unwrap().len(), 4);
        let equilibrium = &response["results"]["equilibrium"];
        assert!((equilibrium["forceBalanceReferenceN"].as_f64().unwrap() - 210_000.0).abs() < 1.0e-8);
        let expected_moment_reference = 210_000.0 * 2.0_f64.sqrt();
        assert!((equilibrium["momentBalanceReferenceNm"].as_f64().unwrap() - expected_moment_reference).abs() < 1.0e-8);
        let moment_balance = &equilibrium["momentBalance"];
        let moment_residual = moment_balance["appliedMomentNm"].as_f64().unwrap()
            + moment_balance["nodalResidualMomentNm"].as_f64().unwrap();
        assert!((moment_balance["residualNm"].as_f64().unwrap() - moment_residual).abs() < 1.0e-8);
        assert!((equilibrium["momentResidualNm"].as_f64().unwrap() - moment_residual).abs() < 1.0e-8);
        assert!(equilibrium["relativeForceImbalance"].as_f64().unwrap() >= 0.0);
        assert!(equilibrium["relativeMomentImbalance"].as_f64().unwrap() >= 0.0);
        assert!(response["results"]["solverDiagnostics"]["converged"].as_bool().unwrap());
        assert!(response["results"]["solverDiagnostics"]["runtimeMs"].as_f64().unwrap() >= 0.0);
        let solver_diagnostics = &response["results"]["solverDiagnostics"];
        assert_eq!(solver_diagnostics["fillEstimateMethod"], "min-degree-symmetric-graph-simulation-v1");
        assert_eq!(solver_diagnostics["conditionEstimateMethod"], "hager-higham-1-norm-iterative-v1");
        assert!(solver_diagnostics["estimatedFactorNonzeros"].as_u64().unwrap() > 0);
        assert!(solver_diagnostics["inputMatrixNonzeros"].as_u64().unwrap() > 0);
        assert!(solver_diagnostics["estimatedFillRatio"].as_f64().unwrap() >= 1.0);
        assert!(solver_diagnostics["conditionEstimate1"].as_f64().unwrap() >= 1.0);
    }

    #[test]
    fn contract_v1_explicit_sparse_lu_is_reported_without_spd_claim() {
        let mut request = valid_request();
        request.solver_preferences = Some(ContractSolverPreferences {
            algorithm: "sparse-direct-lu".to_string(),
            ordering: None,
        });
        let response = execute_contract_request(request);
        assert_eq!(response["status"], "completed");
        assert_eq!(response["results"]["solverDiagnostics"]["method"], "faer-sparse-lu");
        assert_eq!(response["results"]["solverDiagnostics"]["matrixClass"], "unknown");
        assert_eq!(response["results"]["solverDiagnostics"]["matrixClassBasis"], "unknown");
        assert!(response["diagnostics"].as_array().unwrap().iter().any(|item|
            item["code"] == "general-sparse-lu-used" && item["severity"] == "warning"));
    }

    #[test]
    fn contract_v1_adapter_accepts_plane_strain_and_rejects_invalid_edge_loads() {
        let mut request = valid_request();
        request.model.analysis.formulation = "plane-strain".to_string();
        request.model.analysis.element_formulation = Some("bbar".to_string());
        let response = execute_contract_request(request);
        assert_eq!(response["status"], "completed");
        assert_eq!(response["results"]["elementFormulation"], "bbar");

        let mut ambiguous = valid_request();
        ambiguous.model.analysis.formulation = "plane-strain".to_string();
        ambiguous.model.analysis.element_formulation = None;
        let rejected = execute_contract_request(ambiguous);
        assert_eq!(rejected["status"], "failed");
        assert_eq!(rejected["diagnostics"][0]["code"], "unsupported-element-formulation");
        let stress_zz = response["results"]["stresses"][0]["components"]["zz"].as_f64().unwrap();
        let strain_zz = response["results"]["strains"][0]["components"]["zz"].as_f64().unwrap();
        assert!(stress_zz.abs() > 0.0);
        assert_eq!(strain_zz, 0.0);

        let mut request = valid_request();
        request.model.model.edge_tractions.push(ContractEdgeTraction {
            id: "bad-edge".into(),
            element: "e1".into(),
            edge: 4,
            tx: 1.0,
            ty: 0.0,
        });
        let response = execute_contract_request(request);
        assert_eq!(response["status"], "failed");
        assert_eq!(response["diagnostics"][0]["code"], "q4-solve-failed");
    }

    #[test]
    fn contract_v1_adapter_maps_body_forces_and_edge_tractions() {
        let mut request = valid_request();
        request.model.model.edge_tractions.push(ContractEdgeTraction {
            id: "top-traction".into(),
            element: "e1".into(),
            edge: 2,
            tx: 100.0,
            ty: -50.0,
        });
        request.model.model.body_forces.push(ContractBodyForce {
            id: "gravity".into(),
            element: "e1".into(),
            bx: 2.0,
            by: -3.0,
        });
        let response = execute_contract_request(request);
        assert_eq!(response["status"], "completed");
        assert!(response["results"]["solverDiagnostics"]["converged"].as_bool().unwrap());
        assert_eq!(response["results"]["stresses"].as_array().unwrap().len(), 4);
    }

    #[test]
    fn contract_v1_json_boundary_maps_camel_case_element_actions_into_the_physical_solution() {
        fn solve_json(value: Value) -> Value {
            let request_json = serde_json::to_string(&value).unwrap();
            let request: ContractRequest = serde_json::from_str(&request_json)
                .expect("TypeScript-shaped contract JSON must deserialize");
            execute_contract_request(request)
        }

        let baseline = solve_json(valid_request_json());
        assert_eq!(baseline["status"], "completed");
        let baseline_force_reference = baseline["results"]["equilibrium"]["forceBalanceReferenceN"]
            .as_f64().unwrap();
        assert!((baseline_force_reference - 210_000.0).abs() < 1.0e-8);

        let mut traction_json = valid_request_json();
        traction_json["model"]["model"]["edgeTractions"] = json!([{
            "id": "top-traction",
            "element": "e1",
            "edge": 2,
            "tx": 100.0,
            "ty": -50.0
        }]);
        let traction_request: ContractRequest = serde_json::from_str(
            &serde_json::to_string(&traction_json).unwrap()
        ).unwrap();
        assert_eq!(traction_request.model.model.edge_tractions.len(), 1);
        let traction_result = execute_contract_request(traction_request);
        assert_eq!(traction_result["status"], "completed");
        assert_ne!(
            traction_result["results"]["displacements"],
            baseline["results"]["displacements"],
            "camelCase edgeTractions must alter the physical solution"
        );
        let traction_force_reference = traction_result["results"]["equilibrium"]["forceBalanceReferenceN"]
            .as_f64().unwrap();
        let expected_traction_magnitude = 0.01 * 100.0_f64.hypot(-50.0);
        assert!((traction_force_reference - (baseline_force_reference + expected_traction_magnitude)).abs() < 1.0e-8);
        let traction_equilibrium = &traction_result["results"]["equilibrium"];
        let traction_residual = traction_equilibrium["forceResidualN"].as_f64().unwrap();
        let traction_relative = traction_equilibrium["relativeForceImbalance"].as_f64().unwrap();
        assert!(traction_relative.is_finite() && traction_relative >= 0.0);
        assert!((traction_relative - traction_residual / traction_force_reference).abs() < 1.0e-12);

        let mut body_force_json = valid_request_json();
        body_force_json["model"]["model"]["bodyForces"] = json!([{
            "id": "gravity",
            "element": "e1",
            "bx": 2.0,
            "by": -3.0
        }]);
        let body_force_request: ContractRequest = serde_json::from_str(
            &serde_json::to_string(&body_force_json).unwrap()
        ).unwrap();
        assert_eq!(body_force_request.model.model.body_forces.len(), 1);
        let body_force_result = execute_contract_request(body_force_request);
        assert_eq!(body_force_result["status"], "completed");
        assert_ne!(
            body_force_result["results"]["displacements"],
            baseline["results"]["displacements"],
            "camelCase bodyForces must alter the physical solution"
        );
        let body_force_reference = body_force_result["results"]["equilibrium"]["forceBalanceReferenceN"]
            .as_f64().unwrap();
        let expected_body_force_magnitude = 0.01 * 2.0_f64.hypot(-3.0);
        assert!((body_force_reference - (baseline_force_reference + expected_body_force_magnitude)).abs() < 1.0e-8);
        let body_equilibrium = &body_force_result["results"]["equilibrium"];
        let body_residual = body_equilibrium["forceResidualN"].as_f64().unwrap();
        let body_relative = body_equilibrium["relativeForceImbalance"].as_f64().unwrap();
        assert!(body_relative.is_finite() && body_relative >= 0.0);
        assert!((body_relative - body_residual / body_force_reference).abs() < 1.0e-12);
    }

    #[test]
    fn contract_v1_rejects_misspelled_or_snake_case_element_action_fields() {
        let mut snake_case = valid_request_json();
        snake_case["model"]["model"]["edge_tractions"] = json!([]);
        let error = serde_json::from_str::<ContractRequest>(
            &serde_json::to_string(&snake_case).unwrap()
        ).err().expect("snake_case field must not be silently ignored");
        assert!(error.to_string().contains("edge_tractions"));

        let mut misspelled_action = valid_request_json();
        misspelled_action["model"]["model"]["bodyForces"] = json!([{
            "id": "gravity",
            "element": "e1",
            "bx": 2.0,
            "b_y": -3.0
        }]);
        let error = serde_json::from_str::<ContractRequest>(
            &serde_json::to_string(&misspelled_action).unwrap()
        ).err().expect("misspelled body-force component must be rejected");
        assert!(error.to_string().contains("b_y"));
    }

    #[test]
    fn contract_v1_requires_both_prescribed_displacement_components_to_be_present() {
        let mut value = valid_request_json();
        value["model"]["model"]["supports"][0].as_object_mut().unwrap().remove("ux");
        let error = serde_json::from_value::<ContractRequest>(value)
            .err()
            .expect("missing ux must be rejected during deserialization");
        assert!(error.to_string().contains("ux"));
    }

    #[test]
    fn contract_v1_rejects_duplicate_quantities_and_out_of_range_tolerances() {
        let mut duplicate_quantity = valid_request();
        duplicate_quantity.quantities.push("stress".to_string());
        let response = execute_contract_request(duplicate_quantity);
        assert_eq!(response["status"], "failed");
        assert_eq!(response["diagnostics"][0]["code"], "invalid-quantities");

        let mut invalid_relative = valid_request();
        invalid_relative.tolerances.relative_residual = 1.0;
        let response = execute_contract_request(invalid_relative);
        assert_eq!(response["status"], "failed");
        assert_eq!(response["diagnostics"][0]["code"], "invalid-tolerances");

        let mut invalid_force_balance = valid_request();
        invalid_force_balance.tolerances.force_balance_relative = 1.0;
        let response = execute_contract_request(invalid_force_balance);
        assert_eq!(response["status"], "failed");
        assert_eq!(response["diagnostics"][0]["code"], "invalid-tolerances");

        let mut invalid_absolute = valid_request();
        invalid_absolute.tolerances.absolute_residual = Some(0.0);
        let response = execute_contract_request(invalid_absolute);
        assert_eq!(response["status"], "failed");
        assert_eq!(response["diagnostics"][0]["code"], "invalid-tolerances");
    }

    #[test]
    fn contract_v1_adapter_rejects_working_sets_above_the_compiled_wasm_memory_ceiling() {
        let mut request = valid_request();
        request.resource_limits.max_dof = 10_000;
        let side = 63usize;
        request.model.model.nodes = (0..side * side)
            .map(|index| ContractNode {
                id: format!("n{}", index + 1),
                x: (index % side) as f64,
                y: (index / side) as f64,
            })
            .collect();
        request.model.model.elements = (0..(side - 1) * (side - 1))
            .map(|index| {
                let x = index % (side - 1);
                let y = index / (side - 1);
                let node_id = |row: usize, column: usize| format!("n{}", row * side + column + 1);
                ContractElement {
                    id: format!("e{}", index + 1),
                    nodes: [
                        node_id(y, x),
                        node_id(y, x + 1),
                        node_id(y + 1, x + 1),
                        node_id(y + 1, x),
                    ],
                    material: "m1".to_string(),
                }
            })
            .collect();
        let response = execute_contract_request(request);
        assert_eq!(response["status"], "resource-limit");
        assert_eq!(response["diagnostics"][0]["code"], "wasm-memory-ceiling-exceeded");
    }

    #[test]
    fn contract_v1_adapter_enforces_dof_and_memory_budgets() {
        let mut request = valid_request();
        request.resource_limits.max_dof = 4;
        let response = execute_contract_request(request);
        assert_eq!(response["status"], "resource-limit");
        assert_eq!(response["diagnostics"][0]["code"], "max-dof-exceeded");

        let mut request = valid_request();
        request.resource_limits.max_memory_bytes = Some(1024);
        let response = execute_contract_request(request);
        assert_eq!(response["status"], "resource-limit");
        assert_eq!(response["diagnostics"][0]["code"], "memory-budget-exceeded");

        let mut request = valid_request();
        request.resource_limits.max_memory_bytes = Some(2_000_000);
        let response = execute_contract_request(request);
        assert_eq!(response["status"], "completed");
        assert!(response["results"]["solverDiagnostics"]["estimatedMemoryBytes"].as_u64().unwrap() > 0);
        assert_eq!(
            response["results"]["solverDiagnostics"]["memoryEstimateMethod"],
            "conservative-q4-preflight-estimate-v2"
        );

        let mut request = valid_request();
        request.resource_limits.max_runtime_ms = Some(0);
        let response = execute_contract_request(request);
        assert_eq!(response["status"], "failed");
        assert_eq!(response["diagnostics"][0]["code"], "invalid-resource-limits");
    }
}
