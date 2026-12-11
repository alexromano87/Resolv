import { BadRequestException } from '@nestjs/common';
import { QuestionManagementService } from './question-management.service';
import { QuestionMacroArea } from '../entities/question-macro-area.entity';
import { QuestionSection } from '../entities/question-section.entity';
import { QuestionField } from '../entities/question-field.entity';
import { QuestionModel } from '../entities/question-model.entity';

type Row = Record<string, any>;

/** Database in memoria con quanto serve a pasteItems (find, findOne, save, query dei field_Id). */
function createFakeDb() {
  let seq = 10_000;
  const tables = {
    models: [] as Row[],
    macros: [] as Row[],
    sections: [] as Row[],
    fields: [] as Row[],
  };

  const matches = (row: Row, where: Row = {}) =>
    Object.entries(where).every(([key, value]) =>
      value && typeof value === 'object' && (value as any)._type === 'in'
        ? (value as any)._value.includes(row[key])
        : row[key] === value,
    );

  const withRelations = (table: keyof typeof tables, row: Row, relations: string[] = []): Row => {
    if (table === 'macros' && relations.includes('sections')) {
      return {
        ...row,
        sections: tables.sections
          .filter((s) => s.macroAreaId === row.id)
          .map((s) => (relations.includes('sections.fields') ? { ...s, fields: tables.fields.filter((f) => f.sectionId === s.id) } : s)),
      };
    }
    if (table === 'sections') {
      const out: Row = { ...row };
      if (relations.includes('fields')) out.fields = tables.fields.filter((f) => f.sectionId === row.id);
      if (relations.includes('macroArea')) out.macroArea = tables.macros.find((m) => m.id === row.macroAreaId);
      return out;
    }
    return row;
  };

  const repo = (table: keyof typeof tables) => ({
    create: (entity: Row) => ({ ...entity }),
    save: async (entity: Row) => {
      if (entity.id === undefined) {
        entity.id = ++seq;
        tables[table].push(entity);
        return entity;
      }
      const existing = tables[table].find((r) => r.id === entity.id);
      Object.assign(existing!, entity);
      return existing;
    },
    findOne: async ({ where, relations }: { where: Row; relations?: string[] }) => {
      const row = tables[table].find((r) => matches(r, where));
      return row ? withRelations(table, row, relations) : null;
    },
    find: async ({ where, order }: { where?: Row; order?: Row } = {}) => {
      const rows = tables[table].filter((r) => matches(r, where));
      if (order) {
        rows.sort((a, b) => {
          for (const key of Object.keys(order)) if (a[key] !== b[key]) return a[key] - b[key];
          return 0;
        });
      }
      return rows;
    },
    // Solo per la lettura dei field_Id esistenti (unici su tutti i modelli, come nel DB).
    createQueryBuilder: () => {
      const qb: any = {
        select: () => qb,
        getRawMany: async () => tables.fields.map((f) => ({ fieldId: f.fieldId })),
      };
      return qb;
    },
  });

  const repos = new Map<unknown, ReturnType<typeof repo>>([
    [QuestionModel, repo('models')],
    [QuestionMacroArea, repo('macros')],
    [QuestionSection, repo('sections')],
    [QuestionField, repo('fields')],
  ]);
  const manager = { getRepository: (entity: unknown) => repos.get(entity) };
  const modelRepo = { ...repos.get(QuestionModel), manager: { transaction: (cb: (em: typeof manager) => unknown) => cb(manager) } };
  return { tables, modelRepo };
}

describe('QuestionManagementService.pasteItems (copia/incolla tra modelli)', () => {
  let db: ReturnType<typeof createFakeDb>;
  let service: QuestionManagementService;

  const orderedSections = (macroAreaId: number) =>
    db.tables.sections.filter((s) => s.macroAreaId === macroAreaId).sort((a, b) => a.sortOrder - b.sortOrder);

  beforeEach(() => {
    db = createFakeDb();
    const t = db.tables;
    t.models.push({ id: 'm-src', code: 'src' }, { id: 'm-dst', code: 'dst' });
    // Origine: area A con la sotto-area "Organi sociali" (2 domande).
    t.macros.push({ id: 1, modelId: 'm-src', code: 'src_a', label: 'Governance', color: '#111111', sortOrder: 0 });
    t.sections.push({ id: 100, macroAreaId: 1, code: 'src_a_1', title: 'Organi sociali', description: null, sortOrder: 0 });
    t.fields.push(
      { id: 1000, sectionId: 100, fieldId: 'cda', label: 'È presente un CdA?', type: 'radio', options: ['Sì', 'No'], required: true, help: null, allowDocuments: true, weight: 1, sortOrder: 0 },
      { id: 1001, sectionId: 100, fieldId: 'sindaci', label: 'Collegio sindacale?', type: 'radio', options: ['Sì', 'No'], required: false, help: null, allowDocuments: true, weight: 1, sortOrder: 1 },
    );
    // Arrivo: area A e area D con 4 sotto-aree (D.1 … D.4); "cda" esiste già in D.2.
    t.macros.push(
      { id: 10, modelId: 'm-dst', code: 'dst_a', label: 'Identità', color: '#222222', sortOrder: 0 },
      { id: 11, modelId: 'm-dst', code: 'dst_d', label: 'Compliance', color: '#333333', sortOrder: 1 },
    );
    [1, 2, 3, 4].forEach((n) =>
      t.sections.push({ id: 110 + n, macroAreaId: 11, code: `dst_d_${n}`, title: `D${n}`, description: null, sortOrder: 7 + n }),
    );
    t.fields.push(
      { id: 1100, sectionId: 112, fieldId: 'cda', label: 'CdA', type: 'text', sortOrder: 0 },
      { id: 1101, sectionId: 112, fieldId: 'procure', label: 'Procure', type: 'text', sortOrder: 1 },
    );

    service = new QuestionManagementService(
      db.tables.macros as any,
      db.tables.sections as any,
      db.tables.fields as any,
      db.modelRepo as any,
    );
  });

  it('incolla una sotto-area come D2: le successive scalano e i codici esistenti non cambiano', async () => {
    await service.pasteItems({
      targetModelId: 'm-dst',
      kind: 'section',
      sourceIds: [100],
      targetMacroAreaId: 11,
      position: 1,
      fieldIds: { '1000': 'cda_governance', '1001': 'sindaci_gov' },
    });

    const sections = orderedSections(11);
    expect(sections.map((s) => s.title)).toEqual(['D1', 'Organi sociali', 'D2', 'D3', 'D4']);
    expect(sections.filter((s) => s.title !== 'Organi sociali').map((s) => s.code)).toEqual(['dst_d_1', 'dst_d_2', 'dst_d_3', 'dst_d_4']);
    const pasted = sections[1];
    expect(pasted.code).toBe('dst_d_5');
    const fields = db.tables.fields.filter((f) => f.sectionId === pasted.id).sort((a, b) => a.sortOrder - b.sortOrder);
    expect(fields.map((f) => f.fieldId)).toEqual(['cda_governance', 'sindaci_gov']);
    expect(fields[0]).toMatchObject({ label: 'È presente un CdA?', type: 'radio', options: ['Sì', 'No'], required: true });
  });

  it('incolla una sotto-area in coda: diventa D5 e le altre restano dove sono', async () => {
    await service.pasteItems({
      targetModelId: 'm-dst', kind: 'section', sourceIds: [100], targetMacroAreaId: 11, position: 4,
      fieldIds: { '1000': 'cda_2', '1001': 'sindaci_2' },
    });
    expect(orderedSections(11).map((s) => s.title)).toEqual(['D1', 'D2', 'D3', 'D4', 'Organi sociali']);
  });

  it('rifiuta un field_Id già presente nel modello di arrivo e non incolla niente', async () => {
    await expect(service.pasteItems({
      targetModelId: 'm-dst', kind: 'section', sourceIds: [100], targetMacroAreaId: 11, position: 1,
      fieldIds: { '1000': 'cda', '1001': 'sindaci_ok' },
    })).rejects.toThrow(/"cda" è già usato/);
    expect(orderedSections(11)).toHaveLength(4);
  });

  it('rifiuta un field_Id libero nel modello di arrivo ma usato in un altro modello', async () => {
    // "sindaci" esiste solo nel modello di origine: il DB ha un indice unico su tutti i modelli.
    await expect(service.pasteItems({
      targetModelId: 'm-dst', kind: 'section', sourceIds: [100], targetMacroAreaId: 11, position: 1,
      fieldIds: { '1000': 'cda_nuovo', '1001': 'sindaci' },
    })).rejects.toThrow(/"sindaci" è già usato/);
    expect(orderedSections(11)).toHaveLength(4);
  });

  it('rifiuta field_Id ripetuti, vuoti o con caratteri non ammessi', async () => {
    await expect(service.pasteItems({
      targetModelId: 'm-dst', kind: 'fields', sourceIds: [1000, 1001], targetSectionId: 113, position: 0,
      fieldIds: { '1000': 'doppio', '1001': 'doppio' },
    })).rejects.toThrow(/ripetuto/);
    await expect(service.pasteItems({
      targetModelId: 'm-dst', kind: 'fields', sourceIds: [1000], targetSectionId: 113, position: 0,
      fieldIds: { '1000': 'con spazi' },
    })).rejects.toThrow(/solo lettere, numeri e _/);
    await expect(service.pasteItems({
      targetModelId: 'm-dst', kind: 'fields', sourceIds: [1000], targetSectionId: 113, position: 0,
      fieldIds: {},
    })).rejects.toThrow(/mancante/);
  });

  it('incolla domande in testa a una sotto-area: le esistenti scendono', async () => {
    await service.pasteItems({
      targetModelId: 'm-dst', kind: 'fields', sourceIds: [1001, 1000], targetSectionId: 112, position: 0,
      fieldIds: { '1000': 'cda_bis', '1001': 'sindaci_bis' },
    });
    const fields = db.tables.fields.filter((f) => f.sectionId === 112).sort((a, b) => a.sortOrder - b.sortOrder);
    expect(fields.map((f) => f.fieldId)).toEqual(['sindaci_bis', 'cda_bis', 'cda', 'procure']);
  });

  it('incolla un\'area intera in seconda posizione: diventa B e l\'area D diventa C', async () => {
    await service.pasteItems({
      targetModelId: 'm-dst', kind: 'area', sourceIds: [1], position: 1,
      fieldIds: { '1000': 'cda_gov', '1001': 'sindaci_gov' },
    });
    const macros = db.tables.macros.filter((m) => m.modelId === 'm-dst').sort((a, b) => a.sortOrder - b.sortOrder);
    expect(macros.map((m) => m.label)).toEqual(['Identità', 'Governance', 'Compliance']);
    const pasted = macros[1];
    expect(pasted.code.length).toBeLessThanOrEqual(10);
    expect(orderedSections(pasted.id).map((s) => s.title)).toEqual(['Organi sociali']);
    expect(db.tables.fields.filter((f) => f.sectionId === orderedSections(pasted.id)[0].id)).toHaveLength(2);
  });

  it('rifiuta un\'area di arrivo che appartiene a un altro modello', async () => {
    await expect(service.pasteItems({
      targetModelId: 'm-dst', kind: 'section', sourceIds: [100], targetMacroAreaId: 1, position: 0,
      fieldIds: { '1000': 'x1', '1001': 'x2' },
    })).rejects.toBeInstanceOf(BadRequestException);
  });
});
