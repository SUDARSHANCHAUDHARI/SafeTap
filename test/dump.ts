export interface NodeSpec {
  text?: string;
  desc?: string;
  cls?: string;
  id?: string;
  clickable?: boolean;
  password?: boolean;
  focused?: boolean;
  scrollable?: boolean;
  bounds?: [number, number, number, number];
  children?: NodeSpec[];
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Build a uiautomator-style XML dump. Nodes without bounds are stacked as 100px rows. */
export function uiXml(pkg: string, nodes: NodeSpec[]): string {
  let row = 0;
  const render = (n: NodeSpec): string => {
    const b = n.bounds ?? [0, 200 + 100 * row, 1080, 290 + 100 * row++];
    const attrs = [
      `text="${esc(n.text ?? "")}"`,
      `resource-id="${n.id ? `${pkg}:id/${n.id}` : ""}"`,
      `class="${n.cls ?? "android.widget.TextView"}"`,
      `package="${pkg}"`,
      `content-desc="${esc(n.desc ?? "")}"`,
      `clickable="${n.clickable ? "true" : "false"}"`,
      `scrollable="${n.scrollable ? "true" : "false"}"`,
      `focused="${n.focused ? "true" : "false"}"`,
      `password="${n.password ? "true" : "false"}"`,
      `bounds="[${b[0]},${b[1]}][${b[2]},${b[3]}]"`,
    ].join(" ");
    const kids = (n.children ?? []).map(render).join("");
    return kids ? `<node ${attrs}>${kids}</node>` : `<node ${attrs} />`;
  };
  const root = `<node text="" resource-id="" class="android.widget.FrameLayout" package="${pkg}" content-desc="" clickable="false" scrollable="false" focused="false" password="false" bounds="[0,0][1080,2400]">${nodes.map(render).join("")}</node>`;
  return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">${root}</hierarchy>`;
}

/** Ten plain text rows, so a screen counts as "good" quality. */
export function filler(prefix: string, n = 10): NodeSpec[] {
  return Array.from({ length: n }, (_, i) => ({ text: `${prefix} item ${i + 1}` }));
}
