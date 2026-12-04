export interface ElementDescription {
  selector: string;
  tag: string;
  testId: string | null;
  id: string | null;
  role: string | null;
  text: string | null;
}

function escape(value: string): string {
  return typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(value)
    : value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function uniqueIdSelector(id: string): string | null {
  try {
    const matches = document.querySelectorAll(`#${escape(id)}`);
    return matches.length === 1 ? `#${escape(id)}` : null;
  } catch {
    return null;
  }
}

function nthPath(element: Element): string {
  const parts: string[] = [];
  let current: Element | null = element;

  while (current && current !== document.documentElement && parts.length < 5) {
    const tag = current.tagName.toLowerCase();

    if (current.hasAttribute("data-testid")) {
      parts.unshift(`[data-testid="${current.getAttribute("data-testid") ?? ""}"]`);
      break;
    }

    const id = current.getAttribute("id");
    if (id) {
      const byId = uniqueIdSelector(id);
      if (byId) {
        parts.unshift(byId);
        break;
      }
    }

    const parent: Element | null = current.parentElement;
    if (!parent) {
      parts.unshift(tag);
      break;
    }

    const sameTag = Array.from(parent.children).filter(
      (child) => child.tagName === current?.tagName,
    );
    const index = sameTag.indexOf(current) + 1;
    parts.unshift(sameTag.length > 1 ? `${tag}:nth-of-type(${index})` : tag);
    current = parent;
  }

  return parts.join(" > ");
}

function visibleText(element: Element): string | null {
  const text = (element as HTMLElement).innerText ?? element.textContent ?? "";
  const trimmed = text.replace(/\s+/g, " ").trim();
  return trimmed ? trimmed.slice(0, 120) : null;
}

export function describeElement(element: Element): ElementDescription {
  const testId = element.getAttribute("data-testid");
  const id = element.getAttribute("id");
  const role = element.getAttribute("role");

  let selector = nthPath(element);
  if (testId) selector = `[data-testid="${testId}"]`;
  else if (id) {
    const byId = uniqueIdSelector(id);
    if (byId) selector = byId;
  }

  return {
    selector,
    tag: element.tagName.toLowerCase(),
    testId,
    id,
    role,
    text: visibleText(element),
  };
}
