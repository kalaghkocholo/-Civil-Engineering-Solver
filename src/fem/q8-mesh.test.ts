import { describe, expect, it } from "vitest";
import { assembleQ8GlobalSystem } from "./q8-global";
import { generateStructuredQ8Rectangle } from "./q8-mesh";

const material = { id: "steel", E: 200e9, nu: 0.3, thickness: 0.02 };

describe("structured conforming Q8 rectangle mesh", () => {
  it("creates the expected quadratic topology without element-center nodes", () => {
    const model = generateStructuredQ8Rectangle(4, 2, 3, 2, material);
    expect(model.elements).toHaveLength(6);
    // Q8 structured topology: corners + horizontal + vertical edge nodes.
    expect(model.nodes).toHaveLength((3 + 1) * (2 + 1) + 3 * (2 + 1) + (3 + 1) * 2);
    expect(model.nodes.every(node => {\n      const match = /q8-n-(\\d+)-(\\d+)/.exec(node.id);\n      return match !== null && !(Number(match[1]) % 2 === 1 && Number(match[2]) % 2 === 1);\n    })).toBe(true);
    expect(new Set(model.nodes.map(node => node.id)).size).toBe(model.nodes.length);
  });

  it("shares every common midside node and assembles the full rectangular area", () => {
    const model = generateStructuredQ8Rectangle(4, 2, 3, 2, material);
    const assembled = assembleQ8GlobalSystem(model);
    const area = [...assembled.elementData.values()].reduce((sum, element) => sum + element.area, 0);
    expect(area).toBeCloseTo(8, 11);
    expect(assembled.dofCount).toBe(2 * model.nodes.length);
    // Six Q8 elements on a 3x2 grid have seven shared interior edges.
    const edgeCounts = new Map<string, number>();
    for (const element of model.elements) {
      const edgePairs = [[0, 1, 4], [1, 2, 5], [2, 3, 6], [3, 0, 7]] as const;
      for (const [a, b, mid] of edgePairs) {
        const key = [element.nodes[a], element.nodes[b]].sort().join("|");
        const previous = edgeCounts.get(key);
        edgeCounts.set(key, (previous ?? 0) + 1);
        if (previous === 1) {
          const matching = model.elements.find(other => other.id !== element.id
            && other.nodes.includes(element.nodes[a]) && other.nodes.includes(element.nodes[b]));
          expect(matching).toBeDefined();
          expect(matching!.nodes).toContain(element.nodes[mid]);
        }
      }
    }
    expect([...edgeCounts.values()].filter(count => count === 2)).toHaveLength(7);
  });

  it("is deterministic and uses the requested physical dimensions", () => {
    const first = generateStructuredQ8Rectangle(3, 1.5, 2, 1, material);
    const second = generateStructuredQ8Rectangle(3, 1.5, 2, 1, material);
    expect(first).toEqual(second);
    expect(Math.max(...first.nodes.map(node => node.x))).toBe(3);
    expect(Math.max(...first.nodes.map(node => node.y))).toBe(1.5);
  });

  it("rejects invalid dimensions, divisions and material properties", () => {
    expect(() => generateStructuredQ8Rectangle(0, 1, 1, 1, material)).toThrow(/width and height/);
    expect(() => generateStructuredQ8Rectangle(1, 1, 1.5, 1, material)).toThrow(/divisions/);
    expect(() => generateStructuredQ8Rectangle(1, 1, 1, 1, { ...material, nu: 0.5 })).toThrow(/material/);
  });
});
