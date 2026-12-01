# Standalone integral calculator

## Purpose and separation from FEM

The Integral Calculator is a standalone numerical utility. It does not configure or alter quadrature used by any finite-element formulation. Its current scope is one-dimensional definite integration over finite bounds.

## Current numerical method

The calculator implements Gauss–Legendre rules with 1, 2, or 3 points on the parent interval [-1, 1]. It maps the requested physical interval to that parent interval and applies the selected rule.

Composite integration divides [a,b] into a user-selected number of equal panels and applies the same rule independently on each panel. The current UI limits the panel count to 1–1000.

Composite mode reports the absolute and relative difference between an N-panel result and a 2N-panel result. Adaptive mode compares one panel against two half-panels, recursively bisecting where the difference exceeds a mixed absolute/relative tolerance. Defaults are 1e-8 absolute and 1e-6 relative tolerance, with a maximum recursion depth of 16 and a 50,000-function-evaluation budget. The summed local differences are diagnostic estimates, not mathematically guaranteed error bounds. Adaptive mode also performs independent five-point sampling over the initial interval and every accepted leaf panel. Non-finite samples cause an explicit error for sampled singularities or endpoint discontinuities; unusually large isolated sample jumps are reported as heuristic warnings. These checks improve screening but cannot prove continuity or guarantee detection of every narrow singularity or discontinuity. Validation samples count against the same function-evaluation budget.

## Expression syntax

The independent variable is x. Supported arithmetic operators are +, -, *, /, and ^, with parentheses. Supported functions include trigonometric and inverse trigonometric functions, hyperbolic functions, exp, log/ln, log10, sqrt, abs, floor, and ceil. Constants pi and e are supported. Expressions are parsed by a restricted tokenizer/parser; arbitrary JavaScript is not evaluated.

## Validation

Automated tests cover polynomial exactness for the supported Gauss rules, reversed integration bounds, expression parsing, finite-value checks, composite panel accounting, refinement-difference reporting, adaptive integration of smooth functions, reversed bounds, tolerance validation, and maximum-depth handling.

## Known limitations

- No symbolic antiderivative.
- No improper or infinite-interval integration.
- No multidimensional integration.
- Adaptive subdivision is available, but the local difference estimator is not a certified error bound and may not detect every discontinuity or singularity.
- The N-to-2N difference is diagnostic, not a certified error estimate.
- Singularities or discontinuities are not automatically detected or resolved.
