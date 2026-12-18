import katex from "katex";
import "./latex-render.css";

type InputLatexSvgTextProps = {
  source: string;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  interactive?: boolean;
};

const mathmlCache = new Map<string, string>();

function unwrapMathDelimiters(source: string): string {
  const value = source.trim();
  if (value.startsWith("\\\\[") && value.endsWith("\\\\]")) return value.slice(2, -2).trim();
  if (value.startsWith("$$") && value.endsWith("$$")) return value.slice(2, -2).trim();
  if (value.startsWith("$") && value.endsWith("$")) return value.slice(1, -1).trim();
  return value;
}

function extractMathElement(markup: string): string {
  const start = markup.indexOf("<math");
  const end = markup.lastIndexOf("</math>");
  if (start < 0 || end < start) return markup;
  return markup.slice(start, end + "</math>".length);
}

/** Render user-authored TeX as native MathML, without KaTeX's HTML layout tree. */
export function renderInputLatex(source: string): string {
  const expression = unwrapMathDelimiters(source);
  if (expression.length > 10000) {
    return '<span class="katex-error">فرمول بیش از حد طولانی است (حداکثر ۱۰٬۰۰۰ نویسه).</span>';
  }
  const cached = mathmlCache.get(expression);
  if (cached) return cached;

  const markup = katex.renderToString(expression, {
    displayMode: true,
    output: "mathml",
    throwOnError: false,
    trust: false,
    maxExpand: 1000,
    maxSize: 30,
  });
  const mathml = extractMathElement(markup);
  mathmlCache.set(expression, mathml);
  if (mathmlCache.size > 256) mathmlCache.delete(mathmlCache.keys().next().value as string);
  return mathml;
}

/** Conservative logical-canvas bounds for selection and SVG foreignObject clipping. */
export function estimateInputLatexBounds(source: string, fontSize: number): { width: number; height: number } {
  const expression = unwrapMathDelimiters(source);
  const rows = Math.min(100, Math.max(1, expression.split(/\\\\\\\\|\\r?\\n/).length));
  const normalized = expression
    .replace(/\\\\[a-zA-Z]+/g, "xx")
    .replace(/[{}]/g, "")
    .replace(/\\\\[,;! ]/g, " ");
  const longestLine = Math.max(1, ...normalized.split(/\\\\\\\\|\\r?\\n/).map(line => Array.from(line).length));
  const width = Math.min(1480, Math.max(fontSize * 3.2, longestLine * fontSize * 0.78 + fontSize * 2));
  const height = Math.min(2400, Math.max(fontSize * 2.8, rows * fontSize * 2.05));
  return { width, height };
}

export function InputLatexSvgText({ source, x, y, fontSize, color, interactive = false }: InputLatexSvgTextProps) {
  const bounds = estimateInputLatexBounds(source, fontSize);
  return (
    <>
      <foreignObject x={x} y={y} width={bounds.width} height={bounds.height} pointerEvents="none">
        <div
          className="input-latex-svg-content"
          style={{ fontSize: `${fontSize}px`, color }}
          role="img"
          aria-label={`فرمول LaTeX: ${source}`}
          dangerouslySetInnerHTML={{ __html: renderInputLatex(source) }}
        />
      </foreignObject>
      {interactive && <rect x={x} y={y} width={bounds.width} height={bounds.height} fill="transparent" pointerEvents="all" />}
    </>
  );
}

export function InputLatexPreview({ source }: { source: string }) {
  return (
    <div className="input-latex-preview" dir="ltr" aria-label="پیش‌نمایش فرمول LaTeX">
      <div dangerouslySetInnerHTML={{ __html: renderInputLatex(source) }} />
    </div>
  );
}
