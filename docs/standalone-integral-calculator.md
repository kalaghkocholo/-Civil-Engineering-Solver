# Standalone integral calculator

## Purpose and separation from FEM

The Integral Calculator is a standalone numerical utility. It does not configure or alter quadrature used by any finite-element formulation. Its current scope is one-dimensional definite integration over finite bounds.

## Current numerical method

The calculator implements Gauss–Legendre rules with 1, 2, or 3 points on the parent interval [-1, 1]. It maps the requested physical interval to that parent interval and applies the selected rule.

Composite integration divides [a,b] into a user-selected number of equal panels and applies the same rule independently on each panel. The current UI limits the panel count to 1–1000.

The calculator also reports the absolute and relative difference between an N-panel result and a 2N-panel result. This is a refinement indicator only; it is not a mathematically guaranteed error bound and does not by itself establish convergence.

## Expression syntax

The independent variable is x. Supported arithmetic operators are +, -, *, /, and ^, with parentheses. Supported functions include trigonometric and inverse trigonometric functions, hyperbolic functions, exp, log/ln, log10, sqrt, abs, floor, and ceil. Constants pi and e are supported. Expressions are parsed by a restricted tokenizer/parser; arbitrary JavaScript is not evaluated.

## Validation

Automated tests cover polynomial exactness for the supported Gauss rules, reversed integration bounds, expression parsing, finite-value checks, composite panel accounting, refinement-difference reporting, and invalid panel counts.

## Known limitations

- No symbolic antiderivative.
- No improper or infinite-interval integration.
- No multidimensional integration.
- No automatic adaptive subdivision or tolerance-based stopping yet.
- The N-to-2N difference is diagnostic, not a certified error estimate.
- Singularities or discontinuities are not automatically detected or resolved.
