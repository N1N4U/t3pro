# Declarative Settings UI Schema (Theme-Locked)

Plugins build rich Settings UIs using **layout & component primitives** without setting raw colors, backgrounds, or fonts. T3 Pro renders every node using T3 Code's active theme CSS variables.

## Layout Primitives

| `type` | Props |
| :--- | :--- |
| `section` | `title`, `description?`, `children` |
| `card` | `title?`, `description?`, `children` |
| `group` | `children` |
| `row` | `gap?` (`"sm" \| "md" \| "lg"`), `wrap?`, `children` |
| `column` | `gap?`, `children` |
| `grid` | `columns` (`1 \| 2 \| 3`), `gap?`, `children` |
| `tabs` | `defaultTab?`, `tabs: [{ id, label, children }]` |
| `collapsible` | `title`, `defaultOpen?`, `children` |
| `callout` | `tone` (`"info" \| "success" \| "warn" \| "danger"`), `title?`, `message` |
| `divider` | — |
| `spacer` | `size?` (`"sm" \| "md" \| "lg"`) |

## Display & Control Primitives

| `type` | Props |
| :--- | :--- |
| `heading` | `text`, `level?` |
| `paragraph` | `text`, `muted?` |
| `badge` | `text`, `tone?` |
| `codeBlock` | `code`, `label?` |
| `keyValue` | `items: [{ label, value }]` |
| `toggle` | `key`, `label`, `description?`, `defaultValue?` |
| `text` | `key`, `label`, `description?`, `placeholder?`, `secret?`, `defaultValue?` |
| `textarea` | `key`, `label`, `description?`, `rows?`, `placeholder?`, `defaultValue?` |
| `number` | `key`, `label`, `description?`, `min?`, `max?`, `step?`, `defaultValue?` |
| `slider` | `key`, `label`, `description?`, `min`, `max`, `step?`, `unit?`, `defaultValue?` |
| `select` | `key`, `label`, `description?`, `options: [{ label, value }]`, `defaultValue?` |
| `multiSelect` | `key`, `label`, `description?`, `options`, `defaultValue?` |
| `keybind` | `key`, `label`, `description?`, `defaultValue?` |
| `button` | `label`, `action`, `variant?` (`"primary" \| "secondary" \| "ghost" \| "danger"`), `description?` |

## Dynamic Rules

Every node supports optional `visibleWhen` and `disabledWhen`:

```js
{
  type: "text",
  key: "customText",
  label: "Custom Status",
  visibleWhen: { key: "showCustomStatus", equals: true },
}
```
