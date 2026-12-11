import type { MacroArea, PasteKind, Section } from '../../api/checkupQuestions';

/** Una domanda negli appunti: quanto serve per chiederne il field_Id all'incolla. */
export interface ClipboardField {
  id: number;
  fieldId: string;
  label: string;
  sectionTitle: string;
}

/** Ciò che è stato copiato: un'area, una sotto-area o una serie di domande. */
export interface QuestionClipboard {
  kind: PasteKind;
  sourceModelId: string;
  sourceModelLabel: string;
  sourceIds: number[];
  /** Descrizione leggibile, es. "Area D - Governance" o "3 domande". */
  title: string;
  sectionCount: number;
  fields: ClipboardField[];
}

const STORAGE_KEY = 'checkup_questions_clipboard';

// Gli appunti restano nel browser così si possono incollare in un altro modello.
export function loadClipboard(): QuestionClipboard | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as QuestionClipboard) : null;
  } catch {
    return null;
  }
}

export function saveClipboard(value: QuestionClipboard | null) {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* appunti solo in memoria se lo storage non è disponibile */
  }
}

/** Lettera per posizione: 0 → A, 3 → D, 26 → AA (come nel questionario e nel PDF). */
export function letterFor(index: number) {
  let value = Math.max(0, index);
  let reference = '';
  do {
    reference = String.fromCharCode(65 + (value % 26)) + reference;
    value = Math.floor(value / 26) - 1;
  } while (value >= 0);
  return reference;
}

export const sectionRef = (macroIndex: number, sectionIndex: number) => `${letterFor(macroIndex)}.${sectionIndex + 1}`;

/**
 * Toglie dal titolo l'eventuale numero scritto a mano ("D.2 Anticorruzione" →
 * "Anticorruzione"), come fa il questionario: la numerazione viene dalla posizione.
 */
export const stripSectionNumber = (title: string) =>
  (title || '').replace(/^(?:[A-Z0-9]+[_-])?[A-Z](?:[._]\d+)+\s*[-–—:]?\s*/i, '').trim() || title;

export const stripMacroLetter = (label: string) =>
  (label || '').replace(/^(?:[A-Z0-9]+[_-])?[A-Z]\s*[-–—:.]\s*/i, '').trim() || label;

const toClipboardFields = (sections: Section[]): ClipboardField[] =>
  sections.flatMap((section) =>
    (section.fields || []).map((field) => ({
      id: field.id,
      fieldId: field.fieldId,
      label: field.label,
      sectionTitle: stripSectionNumber(section.title),
    })),
  );

export function clipboardFromMacro(model: { id: string; label: string }, macro: MacroArea, macroIndex: number): QuestionClipboard {
  const sections = macro.sections || [];
  return {
    kind: 'area',
    sourceModelId: model.id,
    sourceModelLabel: model.label,
    sourceIds: [macro.id],
    title: `Area ${letterFor(macroIndex)} - ${stripMacroLetter(macro.label)}`,
    sectionCount: sections.length,
    fields: toClipboardFields(sections),
  };
}

export function clipboardFromSection(
  model: { id: string; label: string },
  section: Section,
  macroIndex: number,
  sectionIndex: number,
): QuestionClipboard {
  return {
    kind: 'section',
    sourceModelId: model.id,
    sourceModelLabel: model.label,
    sourceIds: [section.id],
    title: `Sotto-area ${sectionRef(macroIndex, sectionIndex)} - ${stripSectionNumber(section.title)}`,
    sectionCount: 1,
    fields: toClipboardFields([section]),
  };
}

export function clipboardFromFields(model: { id: string; label: string }, fields: ClipboardField[]): QuestionClipboard {
  return {
    kind: 'fields',
    sourceModelId: model.id,
    sourceModelLabel: model.label,
    sourceIds: fields.map((f) => f.id),
    title: fields.length === 1 ? `Domanda "${fields[0].label}"` : `${fields.length} domande`,
    sectionCount: 0,
    fields,
  };
}

export const FIELD_ID_PATTERN = /^[A-Za-z0-9_]+$/;

/** Propone un field_Id libero nel modello di arrivo: l'originale, oppure con suffisso _copia. */
export function suggestFieldId(original: string, used: Set<string>) {
  if (!used.has(original.toLowerCase())) return original;
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `${original}_copia${i === 1 ? '' : i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${original}_${Date.now()}`;
}
