//! Built-in macro definitions — full VERSIONED catalog.
//!
//! Contains the canonical list of all SugarCube 2 builtin macro definitions,
//! organized by category (Control flow, Variables, Output, DOM, Links, etc.).
//!
//! ## Versioning
//!
//! The catalog is the UNION of every macro that ever existed in SugarCube
//! 2.x — including deprecated and removed ones — each carrying:
//!
//! - `added_in`: first version the macro exists in (baseline 2.0.0 for
//!   macros predating finer-grained records);
//! - `deprecated_in` / `removed_in`: lifecycle boundaries;
//! - `descriptors`: per-era description/args, ascending by `since`. The
//!   effective descriptor at a story's version is the last one whose
//!   `since <= version` — this is how the same macro can be described
//!   differently in different SugarCube versions.
//!
//! The raw list must NOT be used for user-facing features (completions,
//! hover, diagnostics) — those go through [`macros_at`] / `descriptor_at`
//! / `status_at` so only macros relevant to the story's pinned
//! `format-version` are surfaced. Structural parsing (tree building,
//! pairing) may use the version-blind lookups: removed macros must still
//! parse syntactically while being flagged.
//!
//! Version data sources: SugarCube v2 docs per-macro History sections,
//! the docs upgrade guides (≥2.37.0 … ≥2.8.0), release notes 2.31.0–2.37.3,
//! and the 2.37.3 engine source (Macro.add scan).

use crate::types::{
    BodyRequirement, FormatVersion, MacroArgDef, MacroArgKind, MacroCategory, MacroDef,
    MacroDescriptor, MacroKind, MacroStatus,
};

/// The latest SugarCube 2 version this catalog knows.
///
/// Stories without a parseable StoryData `format-version` (or with a newer
/// version than the catalog tracks) are treated as this version — fail-open
/// so unusual metadata degrades to the full current surface, never to bogus
/// diagnostics.
pub const SUGARCUBE_LATEST: FormatVersion = FormatVersion::new(2, 37, 3);

/// The full union catalog: every SugarCube 2 macro that ever existed,
/// including deprecated and removed entries.
///
/// **Not for user-facing features.** Use [`macros_at`] for completions,
/// hover, signature help, and version-aware diagnostics.
pub fn builtin_macros() -> &'static [MacroDef] {
    use BodyRequirement::*;
    use MacroArgKind::*;
    use MacroCategory::*;
    use MacroKind::*;

    const V2_0: FormatVersion = FormatVersion::new(2, 0, 0);
    const fn v(major: u32, minor: u32, patch: u32) -> FormatVersion {
        FormatVersion::new(major, minor, patch)
    }
    const fn desc(
        since: FormatVersion,
        description: &'static str,
        args: Option<&'static [MacroArgDef]>,
    ) -> MacroDescriptor {
        MacroDescriptor {
            since,
            description,
            args,
        }
    }
    const fn arg_req(position: usize, label: &'static str, kind: MacroArgKind) -> MacroArgDef {
        MacroArgDef {
            position,
            label,
            is_passage_ref: false,
            is_selector: false,
            is_variable: false,
            is_required: true,
            kind,
        }
    }
    const fn arg_opt(position: usize, label: &'static str, kind: MacroArgKind) -> MacroArgDef {
        MacroArgDef {
            position,
            label,
            is_passage_ref: false,
            is_selector: false,
            is_variable: false,
            is_required: false,
            kind,
        }
    }
    const fn arg_var(position: usize, label: &'static str, is_required: bool) -> MacroArgDef {
        MacroArgDef {
            position,
            label,
            is_passage_ref: false,
            is_selector: false,
            is_variable: true,
            is_required,
            kind: Variable,
        }
    }
    const fn arg_sel(position: usize, label: &'static str, is_required: bool) -> MacroArgDef {
        MacroArgDef {
            position,
            label,
            is_passage_ref: false,
            is_selector: true,
            is_variable: false,
            is_required,
            kind: Selector,
        }
    }
    const fn arg_passage(position: usize, label: &'static str, is_required: bool) -> MacroArgDef {
        MacroArgDef {
            position,
            label,
            is_passage_ref: true,
            is_selector: false,
            is_variable: false,
            is_required,
            kind: String,
        }
    }
    const fn m_def(
        name: &'static str,
        body: BodyRequirement,
        kind: MacroKind,
        category: MacroCategory,
        descriptors: &'static [MacroDescriptor],
    ) -> MacroDef {
        MacroDef {
            name,
            body,
            kind,
            added_in: descriptors[0].since,
            deprecated_in: None,
            removed_in: None,
            deprecation_message: None,
            category,
            container: None,
            container_any_of: None,
            body_is_raw: false,
            descriptors,
        }
    }
    const fn with_parent(mut def: MacroDef, parent: &'static str) -> MacroDef {
        def.container = Some(parent);
        def
    }
    const fn with_parents(
        mut def: MacroDef,
        primary: Option<&'static str>,
        any_of: &'static [&'static str],
    ) -> MacroDef {
        def.container = primary;
        def.container_any_of = Some(any_of);
        def
    }
    const fn with_deprecated(
        mut def: MacroDef,
        deprecated_in: FormatVersion,
        removed_in: Option<FormatVersion>,
        message: &'static str,
    ) -> MacroDef {
        def.deprecated_in = Some(deprecated_in);
        def.removed_in = removed_in;
        def.deprecation_message = Some(message);
        def
    }
    const fn with_raw_body(mut def: MacroDef) -> MacroDef {
        def.body_is_raw = true;
        def
    }

    const ARGS_SWITCH: &[MacroArgDef] = &[arg_req(0, "expression", Expression)];
    const ARGS_SET: &[MacroArgDef] = &[arg_opt(0, "expression", Expression)];
    const ARGS_UNSET: &[MacroArgDef] = &[arg_var(0, "variable", true)];
    const ARGS_TYPE: &[MacroArgDef] = &[
        arg_req(0, "speed", String),
        arg_opt(1, "start", Keyword),
        arg_opt(2, "delay", String),
        arg_opt(3, "class", Keyword),
        arg_opt(4, "classes", String),
        arg_opt(5, "element", Keyword),
        arg_opt(6, "tag", String),
        arg_opt(7, "id", Keyword),
        arg_opt(8, "ID", String),
        arg_opt(9, "keep|none", Keyword),
        arg_opt(10, "skipkey", Keyword),
        arg_opt(11, "key", String),
    ];
    const ARGS_APPEND: &[MacroArgDef] = &[arg_sel(0, "selector", true)];
    const ARGS_ADDCLASS: &[MacroArgDef] =
        &[arg_sel(0, "selector", true), arg_req(1, "class", String)];
    const ARGS_LINK: &[MacroArgDef] = &[
        arg_req(0, "linkText", String),
        arg_passage(1, "passage", false),
    ];
    const ARGS_LINKAPPEND: &[MacroArgDef] = &[
        arg_req(0, "label", String),
        arg_passage(1, "passage", false),
    ];
    const ARGS_ACTIONS: &[MacroArgDef] = &[arg_passage(0, "passage", true)];
    const ARGS_CHECKBOX: &[MacroArgDef] = &[
        arg_var(0, "receiverName", true),
        arg_req(1, "uncheckedValue", String),
        arg_req(2, "checkedValue", String),
    ];
    const ARGS_RADIOBUTTON: &[MacroArgDef] = &[
        arg_var(0, "receiverName", true),
        arg_req(1, "checkedValue", String),
    ];
    const ARGS_TEXTAREA: &[MacroArgDef] = &[
        arg_var(0, "receiverName", true),
        arg_req(1, "defaultValue", String),
        arg_opt(2, "autofocus", Keyword),
    ];
    const ARGS_TEXTBOX: &[MacroArgDef] = &[
        arg_var(0, "receiverName", true),
        arg_req(1, "defaultValue", String),
        arg_passage(2, "passage", false),
        arg_opt(3, "autofocus", Keyword),
    ];
    const ARGS_NUMBERBOX: &[MacroArgDef] = &[
        arg_var(0, "receiverName", true),
        arg_req(1, "defaultValue", Number),
        arg_passage(2, "passage", false),
        arg_opt(3, "autofocus", Keyword),
    ];
    const ARGS_LISTBOX: &[MacroArgDef] = &[
        arg_var(0, "receiverName", true),
        arg_opt(1, "autoselect", Keyword),
    ];
    const ARGS_CYCLE: &[MacroArgDef] = &[
        arg_var(0, "receiverName", true),
        arg_opt(1, "once", Keyword),
        arg_opt(2, "autoselect", Keyword),
    ];
    const ARGS_OPTION: &[MacroArgDef] = &[
        arg_req(0, "label", String),
        arg_opt(1, "value", String),
        arg_opt(2, "selected", Keyword),
    ];
    const ARGS_BACK: &[MacroArgDef] = &[
        arg_opt(0, "linkText", String),
        arg_passage(1, "passage", false),
    ];
    const ARGS_WIDGET: &[MacroArgDef] = &[
        arg_req(0, "widgetName", String),
        arg_opt(1, "container", Keyword),
    ];
    const ARGS_AUDIO: &[MacroArgDef] = &[
        arg_req(0, "trackIdList", String),
        arg_req(1, "actionList", Keyword),
    ];
    const ARGS_PLAYLIST: &[MacroArgDef] = &[
        arg_opt(0, "listId", String),
        arg_req(1, "actionList", Keyword),
    ];
    const ARGS_MASTERAUDIO: &[MacroArgDef] = &[arg_req(0, "actionList", Keyword)];
    const ARGS_CACHEAUDIO: &[MacroArgDef] = &[
        arg_req(0, "trackId", String),
        arg_req(1, "sourceList", String),
    ];
    const ARGS_CREATEAUDIOGROUP: &[MacroArgDef] = &[arg_req(0, "group_id", String)];
    const ARGS_REMOVEPLAYLIST: &[MacroArgDef] = &[arg_req(0, "list_id", String)];

    static BUILTINS: &[MacroDef] = &[
        // ── Control flow ─────────────────────────────────────────────────────
        m_def(
            "if",
            Required,
            Container,
            Control,
            &[desc(
                V2_0,
                "Executes its contents if the given conditional expression evaluates to `true`. If the condition evaluates to `false` and an `<<elseif>>` or `<<else>>` exists, then other contents can be executed.",
                None,
            )],
        ),
        with_parents(
            m_def(
                "elseif",
                Never,
                SubMacro,
                Control,
                &[desc(
                    V2_0,
                    "The else-if branch within an `<<if>>` block. Executes its contents when the parent `<<if>>` evaluates to `false` and this `<<elseif>>`'s conditional evaluates to `true`.",
                    None,
                )],
            ),
            None,
            &["if", "elseif"],
        ),
        with_parent(
            m_def(
                "else",
                Never,
                SubMacro,
                Control,
                &[desc(
                    V2_0,
                    "The else branch within an `<<if>>` block. Executes its contents when the parent `<<if>>` (and any `<<elseif>>` branches) evaluate to `false`.",
                    None,
                )],
            ),
            "if",
        ),
        m_def(
            "for",
            Required,
            Container,
            Control,
            &[
                desc(
                    V2_0,
                    "Repeatedly executes its contents. There are three forms: a conditional-only form, a 3-part conditional form, and a range form. Version note: In this era only the conditional-only and 3-part conditional forms exist; the range form requires SugarCube 2.20.0+.",
                    None,
                ),
                desc(
                    v(2, 20, 0),
                    "Repeatedly executes its contents. There are three forms: a conditional-only form, a 3-part conditional form, and a range form. Version note: In this era the range form cannot iterate over a bare integer and requires the value variable; both require SugarCube 2.37.0+.",
                    None,
                ),
                desc(
                    v(2, 37, 0),
                    "Repeatedly executes its contents. There are three forms: a conditional-only form, a 3-part conditional form, and a range form.",
                    None,
                ),
            ],
        ),
        with_parent(
            m_def(
                "break",
                Never,
                SubMacro,
                Control,
                &[desc(
                    V2_0,
                    "Used within `<<for>>` macros. Terminates the execution of the current `<<for>>`.",
                    None,
                )],
            ),
            "for",
        ),
        with_parent(
            m_def(
                "continue",
                Never,
                SubMacro,
                Control,
                &[desc(
                    V2_0,
                    "Used within `<<for>>` macros. Terminates the execution of the current iteration of the current `<<for>>` and begins execution of the next iteration.",
                    None,
                )],
            ),
            "for",
        ),
        m_def(
            "switch",
            Required,
            Container,
            Control,
            &[desc(
                v(2, 7, 2),
                "Evaluates the given expression and compares it to the value(s) within its `<<case>>` children. Upon a successful match, the matching case will have its contents executed. If no cases match and an optional `<<default>>` case exists, its contents will be executed. At most one case will execute.",
                Some(ARGS_SWITCH),
            )],
        ),
        with_parent(
            m_def(
                "case",
                Optional,
                SubMacro,
                Control,
                &[desc(
                    v(2, 7, 2),
                    "A case arm within a `<<switch>>` block. Its value list is compared against the result of the parent `<<switch>>`'s expression; upon a successful match, this case's contents are executed. At most one case will execute.",
                    Some(&[arg_req(0, "valueList", String)]),
                )],
            ),
            "switch",
        ),
        with_parent(
            m_def(
                "default",
                Optional,
                SubMacro,
                Control,
                &[desc(
                    v(2, 7, 2),
                    "The default arm within a `<<switch>>` block. Executes its contents when no `<<case>>` matched the parent `<<switch>>`'s expression. Must be the final case.",
                    None,
                )],
            ),
            "switch",
        ),
        // ── Variables ─────────────────────────────────────────────────────────
        m_def(
            "set",
            Never,
            Inline,
            Variables,
            &[desc(
                V2_0,
                "Sets story `$variables` and temporary `_variables` based on the given expression.",
                Some(ARGS_SET),
            )],
        ),
        m_def(
            "unset",
            Never,
            Inline,
            Variables,
            &[
                desc(
                    V2_0,
                    "Unsets story `$variables`, temporary `_variables`, and properties of objects stored within either. Version note: Deleting object properties (e.g. `<<unset $pc.armor>>`) requires SugarCube 2.37.0+.",
                    Some(ARGS_UNSET),
                ),
                desc(
                    v(2, 37, 0),
                    "Unsets story `$variables`, temporary `_variables`, and properties of objects stored within either.",
                    Some(ARGS_UNSET),
                ),
            ],
        ),
        m_def(
            "capture",
            Required,
            Container,
            Variables,
            &[desc(
                v(2, 14, 0),
                "Captures story `$variables` and temporary `_variables`, creating localized versions of their values within the macro body.",
                Some(ARGS_UNSET),
            )],
        ),
        m_def(
            "run",
            Never,
            Inline,
            Variables,
            &[desc(
                v(2, 7, 0),
                "Functionally identical to `<<set>>`. Intended to be mnemonically better for uses where the expression is arbitrary code, rather than variables to set — i.e., `<<run>>` to run code, `<<set>>` to set variables.",
                Some(ARGS_SET),
            )],
        ),
        // ── Output ────────────────────────────────────────────────────────────
        m_def(
            "print",
            Never,
            Inline,
            Output,
            &[desc(
                V2_0,
                "Outputs a string representation of the result of the given expression.",
                Some(ARGS_SWITCH),
            )],
        ),
        m_def(
            "=",
            Never,
            Inline,
            Output,
            &[desc(
                V2_0,
                "Outputs a string representation of the result of the given expression. This macro is an alias for `<<print>>`.",
                Some(ARGS_SWITCH),
            )],
        ),
        m_def(
            "-",
            Never,
            Inline,
            Output,
            &[desc(
                V2_0,
                "Outputs a string representation of the result of the given expression. This macro is functionally identical to `<<print>>`, save that it also encodes HTML special characters in the output.",
                Some(ARGS_SWITCH),
            )],
        ),
        m_def(
            "type",
            Required,
            Container,
            Output,
            &[
                desc(
                    v(2, 32, 0),
                    "Outputs its contents a character — technically, a code point — at a time, mimicking a teletype/typewriter. Can type most content: links, markup, macros, etc. Version note: In this era the `class`, `element`, and `id` options (2.33.0+), the `skipkey` option (2.33.1+), and `0s`/`0ms` speed skipping (2.37.0+) are not available.",
                    Some(ARGS_TYPE),
                ),
                desc(
                    v(2, 33, 0),
                    "Outputs its contents a character — technically, a code point — at a time, mimicking a teletype/typewriter. Can type most content: links, markup, macros, etc. Version note: In this era the `skipkey` option (2.33.1+) and `0s`/`0ms` speed skipping (2.37.0+) are not available.",
                    Some(ARGS_TYPE),
                ),
                desc(
                    v(2, 33, 1),
                    "Outputs its contents a character — technically, a code point — at a time, mimicking a teletype/typewriter. Can type most content: links, markup, macros, etc. Version note: In this era a `speed` of `0s`/`0ms` does not skip the typing; that requires SugarCube 2.37.0+.",
                    Some(ARGS_TYPE),
                ),
                desc(
                    v(2, 37, 0),
                    "Outputs its contents a character — technically, a code point — at a time, mimicking a teletype/typewriter. Can type most content: links, markup, macros, etc.",
                    Some(ARGS_TYPE),
                ),
            ],
        ),
        m_def(
            "nobr",
            Required,
            Container,
            Output,
            &[desc(
                V2_0,
                "Executes its contents and outputs the result, after removing leading/trailing newlines and replacing all remaining sequences of newlines with single spaces.",
                None,
            )],
        ),
        m_def(
            "silent",
            Required,
            Container,
            Output,
            &[desc(
                v(2, 37, 0),
                "Causes any output generated within its body to be discarded, except for errors (which will be displayed). Generally useful for formatting blocks of macros for ease of use/readability, while ensuring that no output is generated.",
                None,
            )],
        ),
        with_deprecated(
            m_def(
                "silently",
                Required,
                Container,
                Output,
                &[desc(
                    V2_0,
                    "Deprecated. This macro has been deprecated and should no longer be used. See `<<silent>>` for its replacement.",
                    None,
                )],
            ),
            v(2, 37, 0),
            None,
            "Use `<<silent>>` instead (renamed in SugarCube 2.37.0; `<<silently>>` remains as a compatibility alias).",
        ),
        m_def(
            "do",
            Required,
            Container,
            Output,
            &[desc(
                v(2, 37, 0),
                "Displays its contents. Listens for `<<redo>>` macro commands upon which it updates its contents.",
                Some(&[arg_opt(0, "tag", Keyword), arg_opt(1, "element", Keyword)]),
            )],
        ),
        m_def(
            "redo",
            Never,
            Inline,
            Output,
            &[desc(
                v(2, 37, 0),
                "Causes one or more `<<do>>` macros to update their contents.",
                Some(&[arg_opt(0, "tags", Keyword)]),
            )],
        ),
        // ── DOM / Display ─────────────────────────────────────────────────────
        m_def(
            "append",
            Required,
            Container,
            Dom,
            &[
                desc(
                    V2_0,
                    "Executes its contents and appends the output to the contents of the selected element(s). Version note: The `transition`/`t8n` keywords require SugarCube 2.25.0+.",
                    Some(ARGS_APPEND),
                ),
                desc(
                    v(2, 25, 0),
                    "Executes its contents and appends the output to the contents of the selected element(s).",
                    Some(ARGS_APPEND),
                ),
            ],
        ),
        m_def(
            "prepend",
            Required,
            Container,
            Dom,
            &[
                desc(
                    V2_0,
                    "Executes its contents and prepends the output to the contents of the selected element(s). Version note: The `transition`/`t8n` keywords require SugarCube 2.25.0+.",
                    Some(ARGS_APPEND),
                ),
                desc(
                    v(2, 25, 0),
                    "Executes its contents and prepends the output to the contents of the selected element(s).",
                    Some(ARGS_APPEND),
                ),
            ],
        ),
        m_def(
            "replace",
            Required,
            Container,
            Dom,
            &[
                desc(
                    V2_0,
                    "Executes its contents and replaces the contents of the selected element(s) with the output. Version note: The `transition`/`t8n` keywords require SugarCube 2.25.0+.",
                    Some(ARGS_APPEND),
                ),
                desc(
                    v(2, 25, 0),
                    "Executes its contents and replaces the contents of the selected element(s) with the output.",
                    Some(ARGS_APPEND),
                ),
            ],
        ),
        m_def(
            "remove",
            Never,
            Inline,
            Dom,
            &[desc(
                V2_0,
                "Removes the selected element(s).",
                Some(ARGS_APPEND),
            )],
        ),
        m_def(
            "copy",
            Required,
            Container,
            Dom,
            &[desc(
                V2_0,
                "Outputs a copy of the contents of the selected element(s).",
                Some(ARGS_APPEND),
            )],
        ),
        m_def(
            "addclass",
            Never,
            Inline,
            Dom,
            &[desc(
                V2_0,
                "Adds classes to the selected element(s).",
                Some(ARGS_ADDCLASS),
            )],
        ),
        m_def(
            "removeclass",
            Never,
            Inline,
            Dom,
            &[desc(
                V2_0,
                "Removes classes from the selected element(s).",
                Some(ARGS_ADDCLASS),
            )],
        ),
        m_def(
            "toggleclass",
            Never,
            Inline,
            Dom,
            &[desc(
                V2_0,
                "Toggles classes on the selected element(s) — i.e., adding them if they don't exist, removing them if they do.",
                Some(ARGS_ADDCLASS),
            )],
        ),
        with_raw_body(m_def(
            "script",
            Required,
            Container,
            Dom,
            &[
                desc(
                    V2_0,
                    "Silently executes its contents as either JavaScript or TwineScript code (default: JavaScript). Version note: The optional `language` argument requires SugarCube 2.37.0+.",
                    None,
                ),
                desc(
                    v(2, 37, 0),
                    "Silently executes its contents as either JavaScript or TwineScript code (default: JavaScript).",
                    Some(&[arg_opt(0, "language", Keyword)]),
                ),
            ],
        )),
        // ── Links / Interaction ───────────────────────────────────────────────
        m_def(
            "link",
            Required,
            Container,
            Links,
            &[desc(
                v(2, 8, 0),
                "Creates a link that silently executes its contents when clicked, optionally forwarding the player to another passage. May be called with either the link text and passage name as separate arguments, a link markup, or an image markup.",
                Some(ARGS_LINK),
            )],
        ),
        m_def(
            "button",
            Required,
            Container,
            Links,
            &[desc(
                v(2, 8, 0),
                "Creates a button that silently executes its contents when clicked, optionally forwarding the player to another passage. May be called with either the link text and passage name as separate arguments, a link markup, or an image markup.",
                Some(ARGS_LINK),
            )],
        ),
        m_def(
            "linkappend",
            Required,
            Container,
            Links,
            &[desc(
                V2_0,
                "Creates a single-use link that deactivates itself and appends its contents to its link text when clicked. Essentially, a combination of `<<link>>` and `<<append>>`.",
                Some(ARGS_LINKAPPEND),
            )],
        ),
        m_def(
            "linkprepend",
            Required,
            Container,
            Links,
            &[desc(
                V2_0,
                "Creates a single-use link that deactivates itself and prepends its contents to its link text when clicked. Essentially, a combination of `<<link>>` and `<<prepend>>`.",
                Some(ARGS_LINKAPPEND),
            )],
        ),
        m_def(
            "linkreplace",
            Required,
            Container,
            Links,
            &[desc(
                V2_0,
                "Creates a single-use link that deactivates itself and replaces its link text with its contents when clicked. Essentially, a combination of `<<link>>` and `<<replace>>`.",
                Some(ARGS_LINKAPPEND),
            )],
        ),
        with_deprecated(
            m_def(
                "actions",
                Never,
                Inline,
                Links,
                &[desc(
                    V2_0,
                    "Deprecated. Creates a list of one-shot links to the given passages, each of which is removed from the list after being used. Deprecated in SugarCube v2.37.0.",
                    Some(ARGS_ACTIONS),
                )],
            ),
            v(2, 37, 0),
            None,
            "Deprecated — build the same UI from `<<link>>`s or other navigation macros.",
        ),
        with_deprecated(
            m_def(
                "choice",
                Never,
                Inline,
                Links,
                &[desc(
                    V2_0,
                    "Deprecated. Creates a link that forwards the player to the given passage, adding it to the history. Deprecated in SugarCube v2.37.0.",
                    Some(&[
                        arg_passage(0, "passageName", true),
                        arg_opt(1, "linkText", String),
                    ]),
                )],
            ),
            v(2, 37, 0),
            None,
            "Deprecated — prefer `<<link>>` or `<<button>>`.",
        ),
        with_deprecated(
            m_def(
                "click",
                Required,
                Container,
                Links,
                &[desc(
                    V2_0,
                    "Deprecated. Binds its contents to a link, which silently executes them when clicked, optionally forwarding the player to another passage. Removed in SugarCube 2 — use `<<link>>` instead.",
                    Some(ARGS_LINKAPPEND),
                )],
            ),
            v(2, 8, 0),
            Some(v(2, 37, 0)),
            "Use `<<link>>` instead.",
        ),
        // ── Forms ─────────────────────────────────────────────────────────────
        m_def(
            "checkbox",
            Never,
            Inline,
            Forms,
            &[
                desc(
                    V2_0,
                    "Creates a checkbox, used to modify the value of the variable with the given name. Version note: The `autocheck` keyword requires SugarCube 2.32.0+.",
                    Some(ARGS_CHECKBOX),
                ),
                desc(
                    v(2, 32, 0),
                    "Creates a checkbox, used to modify the value of the variable with the given name.",
                    Some(ARGS_CHECKBOX),
                ),
            ],
        ),
        m_def(
            "radiobutton",
            Never,
            Inline,
            Forms,
            &[
                desc(
                    V2_0,
                    "Creates a radio button, used to modify the value of the variable with the given name. Multiple `<<radiobutton>>` macros may be set up to modify the same variable, which makes them part of a radio button group. Version note: The `autocheck` keyword requires SugarCube 2.32.0+.",
                    Some(ARGS_RADIOBUTTON),
                ),
                desc(
                    v(2, 32, 0),
                    "Creates a radio button, used to modify the value of the variable with the given name. Multiple `<<radiobutton>>` macros may be set up to modify the same variable, which makes them part of a radio button group.",
                    Some(ARGS_RADIOBUTTON),
                ),
            ],
        ),
        m_def(
            "textarea",
            Never,
            Inline,
            Forms,
            &[desc(
                V2_0,
                "Creates a multiline text input block, used to modify the value of the variable with the given name.",
                Some(ARGS_TEXTAREA),
            )],
        ),
        m_def(
            "textbox",
            Never,
            Inline,
            Forms,
            &[desc(
                V2_0,
                "Creates a text input box, used to modify the value of the variable with the given name, optionally forwarding the player to another passage.",
                Some(ARGS_TEXTBOX),
            )],
        ),
        m_def(
            "numberbox",
            Never,
            Inline,
            Forms,
            &[desc(
                v(2, 32, 0),
                "Creates a number input box, used to modify the value of the variable with the given name, optionally forwarding the player to another passage.",
                Some(ARGS_NUMBERBOX),
            )],
        ),
        m_def(
            "listbox",
            Required,
            Container,
            Forms,
            &[
                desc(
                    v(2, 26, 0),
                    "Creates a listbox, used to modify the value of the variable with the given name. The list options are populated via `<<option>>` and/or `<<optionsfrom>>`. Version note: In this era the `<<optionsfrom>>` child tag (2.28.0+) and the optional `<<option>>` value argument (2.29.0+) are not available.",
                    Some(ARGS_LISTBOX),
                ),
                desc(
                    v(2, 29, 0),
                    "Creates a listbox, used to modify the value of the variable with the given name. The list options are populated via `<<option>>` and/or `<<optionsfrom>>`.",
                    Some(ARGS_LISTBOX),
                ),
            ],
        ),
        m_def(
            "cycle",
            Required,
            Container,
            Forms,
            &[
                desc(
                    v(2, 29, 0),
                    "Creates a cycling link, used to modify the value of the variable with the given name. The cycling options are populated via `<<option>>` and/or `<<optionsfrom>>`. Version note: The `once` keyword requires SugarCube 2.36.0+.",
                    Some(ARGS_CYCLE),
                ),
                desc(
                    v(2, 36, 0),
                    "Creates a cycling link, used to modify the value of the variable with the given name. The cycling options are populated via `<<option>>` and/or `<<optionsfrom>>`.",
                    Some(ARGS_CYCLE),
                ),
            ],
        ),
        with_parents(
            m_def(
                "option",
                Never,
                SubMacro,
                Forms,
                &[desc(
                    v(2, 26, 0),
                    "Defines an option within a `<<listbox>>` or `<<cycle>>`. The label is shown to the player; the optional value is what gets assigned to the receiver variable when the option is selected (defaults to the label). The `selected` keyword marks an option as the default.",
                    Some(ARGS_OPTION),
                )],
            ),
            Some("listbox"),
            &["listbox", "cycle"],
        ),
        with_parents(
            m_def(
                "optionsfrom",
                Never,
                SubMacro,
                Forms,
                &[desc(
                    v(2, 28, 0),
                    "Generates options within a `<<listbox>>` or `<<cycle>>` from a collection. Arrays/Sets yield `value, value`; generic objects yield `property name, value`; Maps yield `key, value`.",
                    Some(&[arg_req(0, "collection", Expression)]),
                )],
            ),
            Some("listbox"),
            &["listbox", "cycle"],
        ),
        // ── Navigation ────────────────────────────────────────────────────────
        m_def(
            "goto",
            Never,
            Inline,
            Navigation,
            &[desc(
                V2_0,
                "Immediately forwards the player to the passage with the given name. May be called either with the passage name or with a link markup.",
                Some(ARGS_ACTIONS),
            )],
        ),
        m_def(
            "back",
            Never,
            Inline,
            Navigation,
            &[
                desc(
                    V2_0,
                    "Creates a link that undoes past moments within the story history. May be called with, optional, the link text and passage name as separate arguments, a link markup, or an image markup. Version note: In this era the separate argument form accepts only the link text; the optional passage name argument requires SugarCube 2.37.0+.",
                    Some(ARGS_BACK),
                ),
                desc(
                    v(2, 37, 0),
                    "Creates a link that undoes past moments within the story history. May be called with, optional, the link text and passage name as separate arguments, a link markup, or an image markup.",
                    Some(ARGS_BACK),
                ),
            ],
        ),
        m_def(
            "return",
            Never,
            Inline,
            Navigation,
            &[
                desc(
                    V2_0,
                    "Creates a link that navigates forward to a previously visited passage. May be called with, optional, the link text and passage name as separate arguments, a link markup, or an image markup. Version note: In this era the separate argument form accepts only the link text; the optional passage name argument requires SugarCube 2.37.0+.",
                    Some(ARGS_BACK),
                ),
                desc(
                    v(2, 37, 0),
                    "Creates a link that navigates forward to a previously visited passage. May be called with, optional, the link text and passage name as separate arguments, a link markup, or an image markup.",
                    Some(ARGS_BACK),
                ),
            ],
        ),
        m_def(
            "include",
            Never,
            Inline,
            Navigation,
            &[desc(
                v(2, 15, 0),
                "Outputs the contents of the passage with the given name, optionally wrapping it within an HTML element. May be called either with the passage name or with a link markup.",
                Some(&[
                    arg_passage(0, "passageName", true),
                    arg_opt(1, "elementName", String),
                ]),
            )],
        ),
        // ── Timing ────────────────────────────────────────────────────────────
        m_def(
            "timed",
            Required,
            Container,
            Timing,
            &[desc(
                V2_0,
                "Executes its contents after the given delay, inserting any output into the passage in its place. Additional timed executions may be chained via `<<next>>`.",
                Some(&[arg_req(0, "delay", String)]),
            )],
        ),
        m_def(
            "repeat",
            Required,
            Container,
            Timing,
            &[desc(
                V2_0,
                "Repeatedly executes its contents after the given delay, inserting any output into the passage in its place. May be terminated by a `<<stop>>` macro.",
                Some(&[arg_req(0, "interval", String)]),
            )],
        ),
        with_parents(
            m_def(
                "stop",
                Never,
                SubMacro,
                Timing,
                &[desc(
                    V2_0,
                    "Used within `<<repeat>>` macros. Terminates the execution of the current `<<repeat>>`.",
                    None,
                )],
            ),
            None,
            &["timed", "repeat"],
        ),
        with_parent(
            m_def(
                "next",
                Never,
                SubMacro,
                Timing,
                &[desc(
                    V2_0,
                    "Chains an additional delayed content block within a `<<timed>>` macro. The optional delay is a CSS time value (e.g., `5s`, `500ms`); if omitted, the last delay specified (from a `<<next>>` or the parent `<<timed>>`) is used.",
                    Some(&[arg_opt(0, "delay", String)]),
                )],
            ),
            "timed",
        ),
        // ── Widgets / Audio ───────────────────────────────────────────────────
        m_def(
            "widget",
            Required,
            Container,
            Widgets,
            &[
                desc(
                    V2_0,
                    "Creates a new widget macro with the given name. Widgets allow you to create macros by using the standard macros and markup that you use normally within your story. All widgets may access arguments passed to them via the `_args` special variable. Block widgets may access the contents they enclose via the `_contents` special variable. Version note: In this era the `container` keyword and the `_args`/`_contents` variables (2.36.0+) and the `_args.name` property (2.37.0+) are not available.",
                    Some(ARGS_WIDGET),
                ),
                desc(
                    v(2, 36, 0),
                    "Creates a new widget macro with the given name. Widgets allow you to create macros by using the standard macros and markup that you use normally within your story. All widgets may access arguments passed to them via the `_args` special variable. Block widgets may access the contents they enclose via the `_contents` special variable. Version note: The `_args.name` property requires SugarCube 2.37.0+.",
                    Some(ARGS_WIDGET),
                ),
                desc(
                    v(2, 37, 0),
                    "Creates a new widget macro with the given name. Widgets allow you to create macros by using the standard macros and markup that you use normally within your story. All widgets may access arguments passed to them via the `_args` special variable. Block widgets may access the contents they enclose via the `_contents` special variable.",
                    Some(ARGS_WIDGET),
                ),
            ],
        ),
        m_def(
            "done",
            Required,
            Container,
            Output,
            &[desc(
                v(2, 35, 0),
                "Silently executes its contents when the incoming passage is done rendering and has been added to the page. Generally useful for running code that needs to manipulate elements from the incoming passage, since you must wait until they've been added to the page.",
                None,
            )],
        ),
        m_def(
            "audio",
            Never,
            Inline,
            Audio,
            &[
                desc(
                    V2_0,
                    "Controls the playback of audio tracks, which must be set up via `<<cacheaudio>>`. Version note: In this era group IDs (2.8.0+), the `load`/`unload` actions (2.28.0+), and the `:stopped` predefined group ID (2.37.0+) are not available.",
                    Some(ARGS_AUDIO),
                ),
                desc(
                    v(2, 8, 0),
                    "Controls the playback of audio tracks, which must be set up via `<<cacheaudio>>`. Version note: In this era the `load`/`unload` actions (2.28.0+) and the `:stopped` predefined group ID (2.37.0+) are not available.",
                    Some(ARGS_AUDIO),
                ),
                desc(
                    v(2, 28, 0),
                    "Controls the playback of audio tracks, which must be set up via `<<cacheaudio>>`. Version note: The `:stopped` predefined group ID requires SugarCube 2.37.0+.",
                    Some(ARGS_AUDIO),
                ),
                desc(
                    v(2, 37, 0),
                    "Controls the playback of audio tracks, which must be set up via `<<cacheaudio>>`.",
                    Some(ARGS_AUDIO),
                ),
            ],
        ),
        m_def(
            "playlist",
            Never,
            Inline,
            Audio,
            &[
                desc(
                    V2_0,
                    "Controls the playback of the playlist, which must be set up via `<<createplaylist>>`. Version note: In this era the `listId` argument (2.8.0+) and the `load`/`unload` actions (2.28.0+) are not available.",
                    Some(ARGS_PLAYLIST),
                ),
                desc(
                    v(2, 8, 0),
                    "Controls the playback of the playlist, which must be set up via `<<createplaylist>>`. Version note: The `load`/`unload` actions require SugarCube 2.28.0+.",
                    Some(ARGS_PLAYLIST),
                ),
                desc(
                    v(2, 28, 0),
                    "Controls the playback of the playlist, which must be set up via `<<createplaylist>>`.",
                    Some(ARGS_PLAYLIST),
                ),
            ],
        ),
        m_def(
            "masteraudio",
            Never,
            Inline,
            Audio,
            &[
                desc(
                    v(2, 8, 0),
                    "Controls the master audio settings. Version note: The `load`, `muteonhide`, `nomuteonhide`, and `unload` actions require SugarCube 2.28.0+.",
                    Some(ARGS_MASTERAUDIO),
                ),
                desc(
                    v(2, 28, 0),
                    "Controls the master audio settings.",
                    Some(ARGS_MASTERAUDIO),
                ),
            ],
        ),
        m_def(
            "createplaylist",
            Required,
            Container,
            Audio,
            &[desc(
                v(2, 8, 0),
                "Collects tracks, which must be set up via `<<cacheaudio>>`, into a playlist via its `<<track>>` children.",
                None,
            )],
        ),
        m_def(
            "cacheaudio",
            Never,
            Inline,
            Audio,
            &[
                desc(
                    V2_0,
                    "Caches an audio track for use by the other audio macros. Version note: In this era the older `format:formatId;sources` specifier syntax is used; the modern `formatId|sources` syntax requires SugarCube 2.28.0+.",
                    Some(ARGS_CACHEAUDIO),
                ),
                desc(
                    v(2, 28, 0),
                    "Caches an audio track for use by the other audio macros.",
                    Some(ARGS_CACHEAUDIO),
                ),
            ],
        ),
        m_def(
            "waitforaudio",
            Never,
            Inline,
            Audio,
            &[desc(
                v(2, 8, 0),
                "Displays the loading screen until all currently registered audio has either loaded to a playable state or aborted loading due to errors. Requires tracks to be set up via `<<cacheaudio>>`.",
                None,
            )],
        ),
        m_def(
            "createaudiogroup",
            Required,
            Container,
            Audio,
            &[desc(
                v(2, 19, 0),
                "Collects tracks, which must be set up via `<<cacheaudio>>`, into a group via its `<<track>>` children. Groups are useful for applying actions to multiple tracks simultaneously and/or excluding the included tracks from a larger set when applying actions.",
                Some(ARGS_CREATEAUDIOGROUP),
            )],
        ),
        m_def(
            "removeaudiogroup",
            Never,
            Inline,
            Audio,
            &[desc(
                v(2, 28, 0),
                "Removes the audio group with the given ID.",
                Some(ARGS_CREATEAUDIOGROUP),
            )],
        ),
        m_def(
            "removeplaylist",
            Never,
            Inline,
            Audio,
            &[desc(
                v(2, 8, 0),
                "Removes the playlist with the given ID.",
                Some(ARGS_REMOVEPLAYLIST),
            )],
        ),
        with_deprecated(
            m_def(
                "setplaylist",
                Never,
                Inline,
                Audio,
                &[desc(
                    V2_0,
                    "Deprecated. Sets the playlist with the given ID as the active playlist. Removed in SugarCube v2.37.0 — use <<createplaylist>> instead.",
                    Some(ARGS_REMOVEPLAYLIST),
                )],
            ),
            v(2, 8, 0),
            Some(v(2, 37, 0)),
            "Use `<<createplaylist>>` instead.",
        ),
        with_deprecated(
            m_def(
                "stopallaudio",
                Never,
                Inline,
                Audio,
                &[desc(
                    V2_0,
                    "Deprecated. Stops all currently playing audio. Removed in SugarCube v2.37.0 — use <<audio \":all\" stop>> or <<masteraudio stop>> instead.",
                    None,
                )],
            ),
            v(2, 8, 0),
            Some(v(2, 37, 0)),
            "Use `<<audio \":all\" stop>>` instead.",
        ),
        with_parents(
            m_def(
                "track",
                Never,
                SubMacro,
                Audio,
                &[desc(
                    v(2, 8, 0),
                    "References an audio track within a `<<createaudiogroup>>` or `<<createplaylist>>`. Within `<<createplaylist>>`, an optional action list may follow the track ID (e.g., `volume 0.5`, `own`).",
                    Some(&[
                        arg_req(0, "trackId", String),
                        arg_opt(1, "actionList", Keyword),
                    ]),
                )],
            ),
            Some("createaudiogroup"),
            &["createaudiogroup", "createplaylist"],
        ),
        // ── Deprecated macros ─────────────────────────────────────────────────
        with_deprecated(
            m_def(
                "display",
                Never,
                Inline,
                Navigation,
                &[desc(
                    V2_0,
                    "Deprecated. Includes the passage with the given name within the current passage, optionally wrapping it within an HTML element. Removed in SugarCube 2 — use `<<include>>` instead.",
                    Some(&[arg_passage(0, "passageName", true)]),
                )],
            ),
            v(2, 15, 0),
            Some(v(2, 37, 0)),
            "Use `<<include>>` instead.",
        ),
        with_deprecated(
            m_def(
                "remember",
                Never,
                Inline,
                Variables,
                &[desc(
                    V2_0,
                    "Deprecated. Functionally identical to `<<set>>`, save that it also causes the values of `$variables` to persist over page reloads, game restarts, and even browser restarts. Removed in SugarCube 2 — use `<<set>>` with persistent storage instead.",
                    Some(&[arg_opt(0, "$var to expr", Expression)]),
                )],
            ),
            v(2, 29, 0),
            Some(v(2, 37, 0)),
            "Use the `memorize()` and `recall()` functions instead.",
        ),
        with_deprecated(
            m_def(
                "forget",
                Never,
                Inline,
                Variables,
                &[desc(
                    V2_0,
                    "Deprecated. Functionally identical to `<<unset>>`, save that it also removes the `$variables` from the `<<remember>>` store. Removed in SugarCube 2 — use `<<unset>>` with persistent storage instead.",
                    Some(&[arg_var(0, "$var", true)]),
                )],
            ),
            v(2, 29, 0),
            Some(v(2, 37, 0)),
            "Use the `forget()` function instead.",
        ),
    ];
    BUILTINS
}

/// The version-filtered catalog gate — the ONLY list user-facing features
/// (completions, hover, signature help) should consume.
///
/// Returns every macro that exists (available or deprecated) at `version`,
/// each paired with its era-effective descriptor. Macros removed at or
/// before `version`, and macros not yet added, are excluded — e.g. at
/// SugarCube 2.36.0 the deprecated `<<click>>` is still offered (it exists
/// there), while at 2.37.0 it is not (removed).
pub fn macros_at(version: FormatVersion) -> Vec<(&'static MacroDef, &'static MacroDescriptor)> {
    builtin_macros()
        .iter()
        .filter(|m| m.exists_at(version))
        .filter_map(|m| m.descriptor_at(version).map(|d| (m, d)))
        .collect()
}

/// The effective descriptor + lifecycle status of a named macro at
/// `version`. Returns `None` if the macro is unknown to the catalog.
///
/// The def is returned even when the macro does not exist at `version`
/// (`NotYetAdded` / `Removed`) so callers can build informative
/// diagnostics from its lifecycle fields.
pub fn macro_status_at(
    name: &str,
    version: FormatVersion,
) -> Option<(&'static MacroDef, MacroStatus)> {
    super::lookup::find_macro(name).map(|m| (m, m.status_at(version)))
}

/// Whether the named macro is deprecated (but still present) at `version`.
///
/// Convenience for the token builder's `Deprecated` modifier — the
/// version-aware replacement for the old static deprecated-name set.
pub fn deprecated_at(name: &str, version: FormatVersion) -> bool {
    super::lookup::find_macro(name).is_some_and(|m| m.is_deprecated_at(version))
}
