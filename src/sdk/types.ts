export type PluginPermission =
  | "threads:read"
  | "threads:write"
  | "projects:read"
  | "workspace:read"
  | "chat:read"
  | "chat:write"
  | "ui:mount"
  | "commands:register"
  | "filesystem:read"
  | "filesystem:write"
  | "network:outbound"
  | "system:notify";

export type PluginTag =
  | "AI & Agents"
  | "Appearance"
  | "Chat"
  | "Code Mode"
  | "Commands"
  | "Developer"
  | "Files"
  | "Notifications"
  | "Presence"
  | "Utilities";

export interface PluginConditionRule {
  readonly key: string;
  readonly equals?: unknown;
  readonly notEquals?: unknown;
  readonly truthy?: boolean;
}

export interface PluginUiNodeBase {
  readonly id?: string;
  readonly visibleWhen?: PluginConditionRule;
  readonly disabledWhen?: PluginConditionRule;
}

export type PluginSpacingSize = "sm" | "md" | "lg";
export type PluginSemanticTone = "neutral" | "info" | "success" | "warn" | "danger";
export type PluginButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export interface PluginUiSectionNode extends PluginUiNodeBase {
  readonly type: "section";
  readonly title: string;
  readonly description?: string;
  readonly children: readonly PluginUiNode[];
}

export interface PluginUiCardNode extends PluginUiNodeBase {
  readonly type: "card";
  readonly title?: string;
  readonly description?: string;
  readonly children: readonly PluginUiNode[];
}

export interface PluginUiGroupNode extends PluginUiNodeBase {
  readonly type: "group";
  readonly children: readonly PluginUiNode[];
}

export interface PluginUiRowNode extends PluginUiNodeBase {
  readonly type: "row";
  readonly gap?: PluginSpacingSize;
  readonly align?: "start" | "center" | "end" | "stretch";
  readonly justify?: "start" | "between" | "end";
  readonly wrap?: boolean;
  readonly children: readonly PluginUiNode[];
}

export interface PluginUiColumnNode extends PluginUiNodeBase {
  readonly type: "column";
  readonly gap?: PluginSpacingSize;
  readonly children: readonly PluginUiNode[];
}

export interface PluginUiGridNode extends PluginUiNodeBase {
  readonly type: "grid";
  readonly columns: 1 | 2 | 3;
  readonly gap?: PluginSpacingSize;
  readonly children: readonly PluginUiNode[];
}

export interface PluginUiTabsNode extends PluginUiNodeBase {
  readonly type: "tabs";
  readonly defaultTab?: string;
  readonly tabs: readonly {
    readonly id: string;
    readonly label: string;
    readonly children: readonly PluginUiNode[];
  }[];
}

export interface PluginUiCollapsibleNode extends PluginUiNodeBase {
  readonly type: "collapsible";
  readonly title: string;
  readonly defaultOpen?: boolean;
  readonly children: readonly PluginUiNode[];
}

export interface PluginUiCalloutNode extends PluginUiNodeBase {
  readonly type: "callout";
  readonly tone: Exclude<PluginSemanticTone, "neutral">;
  readonly title?: string;
  readonly message: string;
}

export interface PluginUiDividerNode extends PluginUiNodeBase {
  readonly type: "divider";
}

export interface PluginUiSpacerNode extends PluginUiNodeBase {
  readonly type: "spacer";
  readonly size?: PluginSpacingSize;
}

export interface PluginUiHeadingNode extends PluginUiNodeBase {
  readonly type: "heading";
  readonly text: string;
  readonly level?: 2 | 3 | 4;
}

export interface PluginUiParagraphNode extends PluginUiNodeBase {
  readonly type: "paragraph";
  readonly text: string;
  readonly muted?: boolean;
}

export interface PluginUiBadgeNode extends PluginUiNodeBase {
  readonly type: "badge";
  readonly text: string;
  readonly tone?: PluginSemanticTone;
}

export interface PluginUiCodeBlockNode extends PluginUiNodeBase {
  readonly type: "codeBlock";
  readonly code: string;
  readonly label?: string;
}

export interface PluginUiKeyValueNode extends PluginUiNodeBase {
  readonly type: "keyValue";
  readonly items: readonly { readonly label: string; readonly value: string }[];
}

export interface PluginUiControlBase extends PluginUiNodeBase {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
}

export interface PluginUiToggleNode extends PluginUiControlBase {
  readonly type: "toggle";
  readonly defaultValue?: boolean;
}

export interface PluginUiTextNode extends PluginUiControlBase {
  readonly type: "text";
  readonly placeholder?: string;
  readonly secret?: boolean;
  readonly defaultValue?: string;
}

export interface PluginUiTextareaNode extends PluginUiControlBase {
  readonly type: "textarea";
  readonly placeholder?: string;
  readonly rows?: number;
  readonly defaultValue?: string;
}

export interface PluginUiNumberNode extends PluginUiControlBase {
  readonly type: "number";
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly defaultValue?: number;
}

export interface PluginUiSliderNode extends PluginUiControlBase {
  readonly type: "slider";
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly unit?: string;
  readonly defaultValue?: number;
}

export interface PluginUiSelectNode extends PluginUiControlBase {
  readonly type: "select";
  readonly options: readonly { readonly label: string; readonly value: string }[];
  readonly defaultValue?: string;
}

export interface PluginUiMultiSelectNode extends PluginUiControlBase {
  readonly type: "multiSelect";
  readonly options: readonly { readonly label: string; readonly value: string }[];
  readonly defaultValue?: readonly string[];
}

export interface PluginUiKeybindNode extends PluginUiControlBase {
  readonly type: "keybind";
  readonly defaultValue?: string;
}

export interface PluginUiButtonNode extends PluginUiNodeBase {
  readonly type: "button";
  readonly label: string;
  readonly action: string;
  readonly variant?: PluginButtonVariant;
  readonly description?: string;
}

export type PluginUiNode =
  | PluginUiSectionNode
  | PluginUiCardNode
  | PluginUiGroupNode
  | PluginUiRowNode
  | PluginUiColumnNode
  | PluginUiGridNode
  | PluginUiTabsNode
  | PluginUiCollapsibleNode
  | PluginUiCalloutNode
  | PluginUiDividerNode
  | PluginUiSpacerNode
  | PluginUiHeadingNode
  | PluginUiParagraphNode
  | PluginUiBadgeNode
  | PluginUiCodeBlockNode
  | PluginUiKeyValueNode
  | PluginUiToggleNode
  | PluginUiTextNode
  | PluginUiTextareaNode
  | PluginUiNumberNode
  | PluginUiSliderNode
  | PluginUiSelectNode
  | PluginUiMultiSelectNode
  | PluginUiKeybindNode
  | PluginUiButtonNode;

export type PluginCleanup = () => void | Promise<void>;

export interface PluginLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
  debug(message: string, meta?: Record<string, unknown>): void;
}

export interface PluginSettingsStore {
  get<T = unknown>(key: string, fallback?: T): T;
  set(key: string, value: unknown): void;
  getAll(): Record<string, unknown>;
}

export interface PluginScopedStorage {
  get<T = unknown>(key: string, fallback?: T): T;
  set(key: string, value: unknown): void;
  delete(key: string): void;
}

export interface PluginWorkspaceSnapshot {
  readonly viewMode: "chat" | "ide";
  readonly activeThreadId?: string;
  readonly activeEnvironmentId?: string;
  readonly activeProjectPath?: string;
  readonly activeThreadTitle?: string;
}

export type PluginUiSlot = "header-right" | "status-bar" | "sidebar-footer";

export interface PluginNotificationInput {
  readonly title: string;
  readonly body: string;
  readonly threadId?: string;
  readonly environmentId?: string;
}

export interface T3ProClientContext {
  readonly pluginId: string;
  readonly logger: PluginLogger;
  readonly permissions: readonly PluginPermission[];
  readonly settings: PluginSettingsStore;
  readonly storage: PluginScopedStorage;
  readonly rpc: {
    call<TResult = unknown>(method: string, payload?: unknown): Promise<TResult>;
    on(event: string, handler: (payload: unknown) => void): () => void;
  };
  readonly ui: {
    registerStyle(id: string, cssText: string): () => void;
    mountSlot(slot: PluginUiSlot, id: string, htmlOrElement: string | HTMLElement): () => void;
    toast(message: string, tone?: PluginSemanticTone): void;
    registerSettingsSchema(nodes: readonly PluginUiNode[], onAction?: (action: string) => void | Promise<void>): void;
  };
  readonly workspace: {
    getState(): PluginWorkspaceSnapshot;
    onChange(handler: (state: PluginWorkspaceSnapshot) => void): () => void;
  };
  readonly commands: {
    register(id: string, opts: { label: string; keybind?: string; run: () => void | Promise<void> }): () => void;
  };
  readonly notifications: {
    send(input: PluginNotificationInput): Promise<boolean>;
  };
}

export interface T3ProServerContext {
  readonly pluginId: string;
  readonly logger: PluginLogger;
  readonly permissions: readonly PluginPermission[];
  readonly settings: PluginSettingsStore;
  readonly storage: PluginScopedStorage;
  readonly registerRpc: (method: string, handler: (payload: unknown) => Promise<unknown> | unknown) => void;
  readonly emitEvent: (event: string, payload?: unknown) => void;
  readonly onHostEvent: (event: string, handler: (payload: unknown) => void) => () => void;
  readonly events?: { on: (event: string, handler: (payload: unknown) => void) => unknown; off: (event: string, handler: (payload: unknown) => void) => unknown };
  readonly notifications: {
    send(input: PluginNotificationInput): void;
  };
}

export interface T3ProClientPlugin {
  readonly settingsSchema?: readonly PluginUiNode[];
  onLoad(ctx: T3ProClientContext): PluginCleanup | Promise<PluginCleanup> | void | Promise<void>;
  onSettingsAction?(action: string, ctx: T3ProClientContext): void | Promise<void>;
}

export interface T3ProServerPlugin {
  onLoad(ctx: T3ProServerContext): PluginCleanup | Promise<PluginCleanup> | void | Promise<void>;
}
