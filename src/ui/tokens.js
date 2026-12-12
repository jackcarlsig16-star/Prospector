// shell-facelift-v1 - the one place every design value lives. The four older
// token files (constants/tokens.js, constants/colors.js, accountCard/tokens.js,
// salesAnalytics/theme.js) re-export from here with their values unchanged;
// only src/ui kit components use the unified KIT_* set at the bottom.

// ── HUD palette (constants/tokens.js `T`) ─────────────────────────────────────
export const T = {
  // scout-v2 D8 - neon is Scout's hue, ONE meaning: Scout is listening / thinking / found it (its star, focus ring + glow,
  // the sweep, matched text, the sort it chose, the keyboard row, its popover edge). Only on Scout, never a button fill,
  // never text on a light ground; the periwinkle accent stays the one accent everywhere else.
  neon:    '#39FF14',
  amber:   '#FFB800',
  amber2:  '#F59E0B',
  cyan:    '#00F5FF',
  magenta: '#FF3DFF',
  red:     '#FF4444',
  // tier-badge-metal-colors-v1 - tin nudged off silver's blue-grey hue
  // (was #8899AA, read as "darker silver" not a distinct metal) toward a
  // duller, warmer grey so all four tiers are distinguishable by hue, not
  // just lightness.
  tier: {
    gold:   '#FFD700',
    silver: '#7EB8D4',
    tin:    '#8C8C82',
    slag:   '#555566',
  },
  bg: {
    base:         '#050f05',
    card:         '#0a0f0a',
    cardExpanded: '#0d150d',
    surface:      '#0a1a0f',
  },
  border: {
    muted:  '#333',
    dim:    '#1a1a1a',
    subtle: 'rgba(255,255,255,0.06)',
    mid:    'rgba(255,255,255,0.12)',
  },
  text: {
    primary: '#e8e8e8',
    muted:   '#888',
    dim:     '#555',
  },
  spacing: {
    pill: '2px 7px',
    row:  '12px 14px',
    gap:  { xs: 4, sm: 6, md: 8 },
  },
};

// ── App colors (constants/colors.js `C`) ──────────────────────────────────────
// bg/sur/card/txt/mut/dim are the --c-* vars in index.css (dark on :root, light
// under body.mode-straight-shooter).
export const C = {
  bg: "var(--c-bg)", sur: "var(--c-sur)", card: "var(--c-card)", brd: "#2E3548", brdM: "#3A4258",
  txt: "var(--c-txt)", mut: "var(--c-mut)", dim: "var(--c-dim)",
  gold: T.tier.gold, goldBg: "#1A1500", goldBdr: "#4A3800", goldTxt: "#FFE066",
  silver: T.tier.silver, silverBg: "#15191E", silverBdr: "#3A4250",
  tin: T.tier.tin, tinBg: "#111418", tinBdr: "#2A3340",
  slag: T.tier.slag, slagBg: "#0E0E12", slagBdr: "#26262E",
  green: "#42E890", red: "#F06060", orange: "#F5A050", purple: "#A878F0", blue: "#56A8F8",
};
export const TS = {
  Gold: { c: C.gold, bg: C.goldBg, b: C.goldBdr, t: C.goldTxt, i: "◆" },
  Silver: { c: C.silver, bg: C.silverBg, b: C.silverBdr, t: C.silver, i: "◇" },
  Tin: { c: C.tin, bg: C.tinBg, b: C.tinBdr, t: C.tin, i: "○" },
  Slag: { c: C.slag, bg: C.slagBg, b: C.slagBdr, t: C.slag, i: "×" },
};
// tier-badge-metal-colors-v1 - the single flat tier->color lookup. Several
// call sites had drifted into their own local Gold/Silver/Tin/Slag maps
// (some wrong - e.g. one swapped Silver/Tin, another only had Gold/Silver/
// Bronze and fell back to a neutral color for Tin/Slag). This is the one
// source of truth; import this instead of redefining locally.
export const TIER_COLOR = { Gold: TS.Gold.c, Silver: TS.Silver.c, Tin: TS.Tin.c, Slag: TS.Slag.c };
export const mono = { fontFamily: "'SF Mono', ui-monospace, monospace" };
// business-intel-strategy-visual-redesign-v1 — narrative body text (profile
// field values) reads better as sans-serif; mono stays reserved for data/
// keys/tags/metrics, unchanged everywhere else in the app.
export const sans = { fontFamily: "'Inter', ui-sans-serif, system-ui, -apple-system, sans-serif" };
// Shared preset swatch picker values - projects and businesses create modals both use this set.
// Second row (earth tones) added on request - same flat hex-array structure,
// no named layer, wraps into its own row via the picker's existing
// flex-wrap layout with no rendering changes needed.
export const PRESET_SWATCH_COLORS = ['#6366f1','#3b82f6','#14b8a6','#22c55e','#eab308','#f97316','#ef4444','#ec4899','#8b5cf6','#8B4513','#D2B48C','#C1440E','#808000','#A18A73','#A0522D'];

// ── Account Card (accountCard/tokens.js, account-card-full-redesign-v2) ───────
export const CARD = {
  bg: "#0a0e0a",
  surface: "#0f140f",
  surface2: "#121812",
  border: "#1f2b1f",
  borderStrong: "#2a382a",
  textPrimary: "#e5e5e0",
  textSecondary: "#a0aaa0",
  textMuted: "#6f7b6f",
  textSubtle: "#566056",
};

export const KIND = {
  business: {
    accent: "#4ade80",
    bg: "#0f2a1a",
    text: "#4ade80",
    border: "rgba(74, 222, 128, 0.30)",
    label: "BUSINESS",
  },
  influencer: {
    accent: "#e879f9",
    bg: "#2a0f28",
    text: "#e879f9",
    border: "rgba(232, 121, 249, 0.30)",
    label: "INFLUENCER",
  },
};

// account-card-color-fix-and-guided-generate-v1 (Part A1) — role colors
// restored from the exact pre-redesign values (git show 0f6d605), not
// invented. Green/magenta stay reserved for kind identity + the primary
// action; these mark specific control roles instead.
export const ROLE = {
  intelligenceLabel: "#c8922a", // pre-redesign "Intelligence" section label
  dealStageLabel: "#f59e0b",    // pre-redesign "Deal Stage" section label
  stageAccent: "#56A8F8",       // blue/teal — Stage control identity
  neutralGray: "#9aa0a6",       // true neutral (no green cast) — Source/Cold
  // account-card-cleanup-v1 Stage 1 — warm, saturated "orange creamsicle,"
  // deliberately distinct from C.orange (#F5A050, already load-bearing as a
  // warning/attention color elsewhere) and ROLE.dealStageLabel/Comms amber
  // (#f59e0b). Reserved for Generate-type actions only — meant to become
  // the app's trusted "this is accurate, generated output" signal, so it
  // must not get diluted by reuse elsewhere.
  generateAccent: "#FF8A3D",
  // generation-modal-advanced-inputs-v1 — Project's own accent family,
  // established as a real reusable token (not an inline hex) per the spec's
  // explicit instruction, so LinkedProjects.js or anywhere else Project
  // context appears can pick it up later without re-deriving a color.
  // Deliberately a different red from C.red (#F06060, already load-bearing
  // for danger/error/Competitor elsewhere) - Project is a category, not a
  // warning, and needs to read distinctly from ROLE.generateAccent's orange
  // when the two sit side by side in the same panel.
  projectAccent: "#E5484D",
  // generation-modal-project-picker-and-advanced-visibility-v1 — third
  // terminal accent, same family logic as generateAccent (orange) and
  // projectAccent (red): glow-not-fill, thin border, monospace label.
  // Deliberately distinct from the #2dd4bf teal already scattered around
  // the app (AccountCardComms's old email-type toggle, plan-type toggles)
  // - this is a real named accent for "this is an expansion/disclosure
  // control," not a restyle of an existing ad hoc teal usage.
  advancedAccent: "#22D3EE",
};

export const CARD_TYPE = {
  name:        { fontSize: 16, fontWeight: 600 },
  metaPrimary: { fontSize: 13, fontWeight: 400 },
  body:        { fontSize: 13, fontWeight: 400 },
  metaSecond:  { fontSize: 12, fontWeight: 400 },
  sectionLbl:  { fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" },
  tiny:        { fontSize: 10, fontWeight: 400 },
};

export const CARD_RADIUS = { sm: 4, md: 6, lg: 8 };

// ── Sales module (salesAnalytics/theme.js, sales-analytics-design-v1) ─────────
export const SA_DARK_VALUES = {
  // ui-clarity-v1 Stage 1 (H1/H2): ground < surface < surface2 are three visible steps (~1.25:1 each); border passes
  // 3:1 on surface2 so every control edge and card edge is visible; faint passes 4.5:1 on surface2 so no readable text
  // fails. inset stays below surface (cards inside cards, text areas); track is the low-contrast divider.
  ground: '#0B0D10', surface: '#1E242C', surface2: '#2E3540', border: '#788290',
  text: '#E9ECF0', muted: '#A8B2C0', faint: '#99A3B2',
  accent: '#8FA8FF', // the ONE accent - primary button, selected states, Apollo source badge
  good: '#3DD68C', warn: '#F2B544', bad: '#FF7878',
  barNeutral: '#6E7A8A', // the leaderboard's inline Delivered bar fill (not cohort/status-colored on purpose)
  // sales-goals-v1 REV4 (specs/design/goals-mockup.dc.html)
  track: '#3C444F', // row dividers, empty bar/ring track
  inset: '#12161B', // cards inside cards, text areas
  borderStrong: '#8792A2', // checkbox outlines, an expanded card's border
  link: '#AFC0FF',
  soft: '#C9D0D9', // secondary text a step brighter than muted
  neutral: '#99A3B2', // "not started" status; also the text of an uncategorised type chip, so it passes 4.5:1 like faint
};

// Print media (DECIDED): white ground/surface, dark text, same accent/
// status hues as the screen - only the 7 values that actually differ are
// listed, the rest spread from SA_DARK_VALUES unchanged.
export const SA_PRINT_VALUES = {
  ...SA_DARK_VALUES,
  ground: '#FFFFFF', surface: '#FFFFFF', surface2: '#F7F8FA', border: '#E3E6EA',
  text: '#14171C', muted: '#5B6470', faint: '#8A93A0',
  track: '#E3E6EA', inset: '#F7F8FA', borderStrong: '#B8BEC7', link: '#3A55C8', soft: '#3B4350', neutral: '#B8BEC7',
};

// A handful of call sites need a translucent wash of SA.bad (row tints,
// pill backgrounds, banner borders) - string-concatenating a hex alpha
// suffix onto a CSS var() reference isn't valid CSS, so these are
// pre-mixed instead via color-mix() (Chromium has supported this for
// years - this app already assumes an evergreen browser, Google Fonts/
// CSS Grid are used unconditionally elsewhere). Three levels, covering
// every alpha value previously hand-picked per call site.
export const SA_BAD_TINT = 'color-mix(in srgb, var(--sa-bad) 5%, transparent)'; // row backgrounds
export const SA_BAD_BG = 'color-mix(in srgb, var(--sa-bad) 10%, transparent)'; // pill/banner backgrounds
export const SA_BAD_BORDER = 'color-mix(in srgb, var(--sa-bad) 27%, transparent)'; // banner borders

export const saSans = { fontFamily: "'Geist', ui-sans-serif, system-ui, -apple-system, sans-serif" };
export const saMono = { fontFamily: "'Geist Mono', ui-monospace, monospace" };

// Small uppercase labels use Geist Mono; everything else uses Geist (UI).
// SA_TYPE.body is also applied once, on #sales-analytics-root itself, so
// every element inherits Geist by default (the app's own global body CSS
// sets monospace - without this, anything here that doesn't explicitly
// request SA_TYPE.label would silently inherit that instead of Geist).
export const SA_TYPE = {
  pageTitle: { ...saSans, fontSize: 34, fontWeight: 600, letterSpacing: '-0.025em' },
  cardTitle: { ...saSans, fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em' },
  kpiValue: { ...saSans, fontSize: 38, fontWeight: 600, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' },
  body: { ...saSans, fontSize: 14 },
  label: { ...saMono, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em' },
};

export const SA_SHAPE = {
  radiusCard: 14,
  radiusInner: 10,
  radiusPill: 999,
  space: [4, 8, 12, 16, 24], // index by scale step, e.g. SA_SHAPE.space[2] === 12
};

// ── UI kit (shell-facelift-v1) ────────────────────────────────────────────────
// The one shared shell vocabulary: the sales module's look (Geist UI, Geist
// Mono labels, one blue accent) for every page that adopts src/ui. Dark is the
// sales screen palette; light (body.mode-straight-shooter) starts from the
// sales print palette. New values only where a check needed them:
// - control: input / switch outlines (3:1 against surface2, WCAG 1.4.11).
// - light good/warn/bad: the sales print hues are 1.8-2.1:1 on white; these
//   sit at >= 5:1 on white and carry a ground-colour glyph at >= 4.5:1 (a
//   StatusPill always carries an icon + label, never color alone).
// - dangerInk: danger button text; light bad is 4.0:1 on white, under 4.5.
export const KIT_SPACE = [4, 8, 12, 16, 24, 32];
export const KIT_MAX_WIDTH = 1100;
export const KIT_RADIUS = { card: SA_SHAPE.radiusCard, inner: SA_SHAPE.radiusInner, control: 8, pill: SA_SHAPE.radiusPill };

// FIX priority-colors-v1 - one hue per priority level ([screen, print/light]): P1 orange (not the Generate orange
// #FF8A3D), P2 amber, P3 teal, P4 slate; overdue is the danger red elsewhere. Every value >= 3:1 on its surface and
// the label text >= 4.5:1 on a 22% wash of it (labels always present anyway - never colour alone). REVISABLE hexes.
export const KIT_PRIORITY = { P1: ['#FF9F57', '#C2410C'], P2: ['#F2C94C', '#9A6700'], P3: ['#4FD1C5', '#0F766E'], P4: ['#94A3B8', '#4B5563'] };
const prio = i => Object.fromEntries(Object.entries(KIT_PRIORITY).map(([k, v]) => [`prio${k}`, v[i]]));

export const KIT_DARK = {
  ground: SA_DARK_VALUES.ground,
  surface: SA_DARK_VALUES.surface, surface2: SA_DARK_VALUES.surface2, inset: SA_DARK_VALUES.inset,
  border: SA_DARK_VALUES.border, divider: SA_DARK_VALUES.track, control: SA_DARK_VALUES.borderStrong,
  text: SA_DARK_VALUES.text, soft: SA_DARK_VALUES.soft, muted: SA_DARK_VALUES.muted, faint: SA_DARK_VALUES.faint,
  accent: SA_DARK_VALUES.accent, onAccent: SA_DARK_VALUES.ground, link: SA_DARK_VALUES.link,
  good: SA_DARK_VALUES.good, warn: SA_DARK_VALUES.warn, bad: SA_DARK_VALUES.bad, off: SA_DARK_VALUES.borderStrong,
  dangerInk: SA_DARK_VALUES.bad,
  // company-panel-v2 L9 - the "generated" ombre runs accent -> the app's Generate orange.
  generatedFrom: SA_DARK_VALUES.accent, generatedTo: ROLE.generateAccent,
  // companies-v2 C1 - the second-level (sub-view) tabs: word + icon, a rule under the row, no box.
  subTab: '#8B95A3', subTabIcon: '#5E6773', subTabOn: SA_DARK_VALUES.text, subTabOnIcon: SA_DARK_VALUES.accent, subTabRule: '#232A33',
  ...prio(0),
};

// Light keeps the print palette's text and status hues; its own ground / surface2 / border / control / faint are the
// values that pass the same floors on a white surface (the print palette itself is unchanged, the PDF still prints).
export const KIT_LIGHT = {
  ground: '#E9ECF1',
  surface: SA_PRINT_VALUES.surface, surface2: '#DDE2E9', inset: '#F3F5F8',
  border: '#727C89', divider: '#CDD3DB', control: '#6B7582',
  text: SA_PRINT_VALUES.text, soft: SA_PRINT_VALUES.soft, muted: '#596270', faint: '#5B6471',
  accent: SA_PRINT_VALUES.link, onAccent: '#E9ECF1', link: SA_PRINT_VALUES.link,
  good: '#167A3F', warn: '#8A5B00', bad: '#C42D3C', off: '#5F6975',
  dangerInk: '#B42F3E',
  generatedFrom: SA_PRINT_VALUES.link, generatedTo: ROLE.generateAccent,
  subTab: '#596270', subTabIcon: '#6B7582', subTabOn: SA_PRINT_VALUES.text, subTabOnIcon: SA_PRINT_VALUES.link, subTabRule: '#CDD3DB',
  ...prio(1),
};

export const KIT_TYPE = {
  title: SA_TYPE.pageTitle,
  subtitle: { ...saSans, fontSize: 14 },
  cardTitle: SA_TYPE.cardTitle,
  body: SA_TYPE.body,
  small: { ...saSans, fontSize: 13 },
  label: SA_TYPE.label,
};

// sales-ia-v1 - segmented control (a page header's sub-views and person
// filter). Mono labels like every kit label; one accent (focus ring only).
export const KIT_SEGMENTED = { height: 28, padding: '0 12px', radius: 7, gap: 2, inset: 3 };
// companies-v2 C1 - second-level tabs (Tabs level="sub"); colors are the subTab* keys of KIT_DARK / KIT_LIGHT.
export const KIT_SUBTAB = { height: 38, fontSize: 13, icon: 14, underline: 2, gap: 6, padX: 10 };
// companies-v2 C3 - FilterSelect variant="pill": label + value + caret in one pill; accent edge when not the default.
export const KIT_FILTER_PILL = { height: 30, padX: 12, caret: 12 };
// companies-v2 C2 - a screen's page actions in the frame row: 30 px buttons in groups (tiny mono group word + 1 px divider).
export const KIT_PAGE_ACTIONS = { height: 30, gap: 6, icon: 14, divider: 18 };
// companies-v2 C4 - the in-row Priority control: the select drawn as an outline pill in the level's hue, with a caret.
export const KIT_PILL_SELECT = { height: 22, radius: 6, padX: 8, caret: 10 };

// pipeline-wide-table-v1 - DataTable: one line per row, 13px text. The box
// fits the viewport (minus bottomGap) so the sticky header holds while the
// rows scroll; compact = the phone list.
// dense (sales-ia-v2, Pipeline > Companies only): 28 px rows so >= 25 fit at 1440x900.
export const KIT_TABLE = { rowHeight: 34, headHeight: 34, groupHeight: 36, denseRowHeight: 28, denseHeadHeight: 28, denseGroupHeight: 26, fontSize: 13, minHeight: 240, bottomGap: 8, compactRowMinHeight: 60, compactGroupHeight: 44 };

// pipeline-quick-panel-v1 - EditableCell: the editor sits inside a KIT_TABLE
// row, so it is shorter than .ui-input; dateWidth is what a native date input
// (mm/dd/yyyy + its picker) needs as a column width at the table's font size.
export const KIT_EDITABLE = { height: 26, padX: 6, pencil: 11, dateWidth: 118 };

// partner-details-drawers-v1 - Drawer: the header row of a folded section
// (label · summary · count · Show ▸ / Hide ▾) and the gap to its body.
export const KIT_DRAWER = { headHeight: 36, gap: 8 };

// facade-v1 P10 - Kit v2 "loose on purpose" (specs/design/kit-v2/, rulings Dec 1 22:20): four ways to separate things
// (faded line · hairline · outlined box · filled card) and three control shapes (round · soft · square). Dark only.
// A page opts in whole with <KitPage version={2}>; a page without it stays kit v1.
export const KIT2 = {
  ground: '#0B0D10', track: '#12161B', raise: '#2E3540', text: '#E9ECF0', body: '#C9D0D9', muted: '#A8B2C0', link: '#AFC0FF', accent: '#8FA8FF',
  line: 'rgba(120,130,144,.42)', hairline: 'rgba(120,130,144,.20)', trackEdge: 'rgba(120,130,144,.28)', good: '#3DD68C', gap: '#F2B544', bad: '#FF6B6B', scout: '#FF8A3D', teal: '#23B09F',
  radius: { box: 10, card: 16, soft: 8, softInner: 5, round: 999, square: 0 },
  control: { height: 34, tag: 22, seg: 26 },
};
// K23: the rainbow is the AI mark - a 1 px edge on a control that spends a Claude call or opens AI-written content.
export const KIT2_RAINBOW = 'linear-gradient(90deg,#FF8A3D,#E2418A,#B692F6,#5AA9FF,#3DD68C)';
// K24: a section's identity - ONLY a square bar and its count, never a round dot (those are members) and never a
// value in a chart. Amber, the alert red, Scout orange and the band colours are not in here on purpose.
export const SECTION_COLORS = { signals: '#B692F6', people: '#5AA9FF', todos: '#2FD3E0', waiting: '#F08BD0', notes: '#B8D94A', client: '#3DD68C', files: '#A8B2C0' };
export const SECTION_EMPTY = '#8A93A0';
// The count's ink: the section's colour once the row holds something, the empty grey at 0, "—" or while loading.
export const sectionInk = (id, count) => (typeof count === 'number' && count > 0 && SECTION_COLORS[id]) || SECTION_EMPTY;
// The mono eyebrow and the "where you are" bar carry the workspace's own colour; a colour too dark to read on the
// ground is lifted toward white until it reaches 4.5:1 (the hue is kept).
const k2rgb = hex => hex.replace('#', '').match(/../g).map(h => parseInt(h, 16));
const k2lum = c => { const [r, g, b] = c.map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const kit2Contrast = (a, b) => { const [hi, lo] = [k2lum(k2rgb(a)), k2lum(k2rgb(b))].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
export function kit2Ink(hex, ground = KIT2.ground) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return KIT2.muted;
  let c = k2rgb(hex);
  for (let i = 0; i < 20 && kit2Contrast('#' + c.map(v => v.toString(16).padStart(2, '0')).join(''), ground) < 4.5; i++) c = c.map(v => Math.round(v + (255 - v) * 0.12));
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
}
