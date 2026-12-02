use faer::linalg::solvers::Solve;
use faer::sparse::linalg::solvers::{Llt, SymbolicLlt};
use faer::sparse::{SparseColMat, Triplet};
use faer::{Mat, Side};
use wasm_bindgen::prelude::*;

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

/// Minimal ABI smoke endpoint. This is not a FEM solver or a production engine.
#[wasm_bindgen]
pub fn faer_sparse_spd_smoke() -> Result<Vec<f64>, JsValue> {
    solve_spd_probe().map_err(|message| JsValue::from_str(&message))
}

#[cfg(test)]
mod tests {
    use super::solve_spd_probe;

    #[test]
    fn sparse_llt_solves_a_small_spd_system() {
        let result = solve_spd_probe().expect("the SPD probe should factor and solve");
        assert_eq!(result.len(), 3);
        assert!((result[0] - 1.0 / 11.0).abs() < 1e-12);
        assert!((result[1] - 7.0 / 11.0).abs() < 1e-12);
        assert!(result[2] < 1e-12);
    }
}
