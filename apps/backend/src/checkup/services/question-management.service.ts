import { Injectable, NotFoundException, ConflictException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { QuestionMacroArea } from '../entities/question-macro-area.entity';
import { QuestionSection } from '../entities/question-section.entity';
import { QuestionField } from '../entities/question-field.entity';
import { QuestionModel } from '../entities/question-model.entity';
import {
  CreateQuestionModelDto,
  UpdateQuestionModelDto,
  CreateMacroAreaDto,
  UpdateMacroAreaDto,
  CreateSectionDto,
  UpdateSectionDto,
  CreateFieldDto,
  UpdateFieldDto,
  PasteQuestionsDto,
} from '../dto/question-management.dto';
import { ImportMacroInput, DEFAULT_MACRO_COLORS } from '../common/question-model-structure';

@Injectable()
export class QuestionManagementService {
  constructor(
    @InjectRepository(QuestionMacroArea)
    private macroAreaRepo: Repository<QuestionMacroArea>,
    @InjectRepository(QuestionSection)
    private sectionRepo: Repository<QuestionSection>,
    @InjectRepository(QuestionField)
    private fieldRepo: Repository<QuestionField>,
    @InjectRepository(QuestionModel)
    private modelRepo: Repository<QuestionModel>,
  ) {}

  private sanitizeCode(code: string) {
    return code.replace(/[^a-zA-Z0-9_]/g, '');
  }

  private async generateUniqueMacroCode(
    baseCode: string,
    modelCode: string,
  ) {
    const sanitizedBase = this.sanitizeCode(baseCode) || 'm';
    const sanitizedModel = this.sanitizeCode(modelCode) || 'model';
    const limit = 10;

    const makeCandidate = (suffix?: string) => {
      if (!suffix) {
        const raw = `${sanitizedModel}_${sanitizedBase}`;
        return raw.length <= limit ? raw : raw.slice(0, limit);
      }
      const maxBase = Math.max(1, limit - (suffix.length + 1));
      const base = `${sanitizedModel}_${sanitizedBase}`.slice(0, maxBase);
      return `${base}_${suffix}`;
    };

    const firstCandidate = makeCandidate();
    const firstExisting = await this.macroAreaRepo.findOne({ where: { code: firstCandidate } });
    if (!firstExisting) return firstCandidate;

    let counter = 1;
    while (counter < 1000) {
      const candidate = makeCandidate(String(counter));
      const existing = await this.macroAreaRepo.findOne({ where: { code: candidate } });
      if (!existing) return candidate;
      counter += 1;
    }

    return makeCandidate(String(Date.now()).slice(-4));
  }

  private async generateUniqueSectionCode(
    baseCode: string,
    modelCode: string,
  ) {
    const sanitizedBase = this.sanitizeCode(baseCode) || 'section';
    const sanitizedModel = this.sanitizeCode(modelCode) || 'model';
    // La colonna `code` di checkup_question_sections è varchar(20).
    const limit = 20;

    const makeCandidate = (suffix?: string) => {
      if (!suffix) {
        const raw = `${sanitizedModel}_${sanitizedBase}`;
        return raw.length <= limit ? raw : raw.slice(0, limit);
      }
      const maxBase = Math.max(1, limit - (suffix.length + 1));
      const base = `${sanitizedModel}_${sanitizedBase}`.slice(0, maxBase);
      return `${base}_${suffix}`;
    };

    const firstCandidate = makeCandidate();
    const firstExisting = await this.sectionRepo.findOne({ where: { code: firstCandidate } });
    if (!firstExisting) return firstCandidate;

    let counter = 1;
    while (counter < 1000) {
      const candidate = makeCandidate(String(counter));
      const existing = await this.sectionRepo.findOne({ where: { code: candidate } });
      if (!existing) return candidate;
      counter += 1;
    }

    return makeCandidate(String(Date.now()).slice(-6));
  }

  private async generateUniqueFieldId(
    baseFieldId: string,
    modelCode: string,
  ) {
    const sanitizedBase = this.sanitizeCode(baseFieldId) || 'field';
    const sanitizedModel = this.sanitizeCode(modelCode) || 'model';
    const limit = 100;

    const makeCandidate = (suffix?: string) => {
      if (!suffix) {
        const raw = `${sanitizedModel}_${sanitizedBase}`;
        return raw.length <= limit ? raw : raw.slice(0, limit);
      }
      const maxBase = Math.max(1, limit - (suffix.length + 1));
      const base = `${sanitizedModel}_${sanitizedBase}`.slice(0, maxBase);
      return `${base}_${suffix}`;
    };

    const firstCandidate = makeCandidate();
    const firstExisting = await this.fieldRepo.findOne({ where: { fieldId: firstCandidate } });
    if (!firstExisting) return firstCandidate;

    let counter = 1;
    while (counter < 1000) {
      const candidate = makeCandidate(String(counter));
      const existing = await this.fieldRepo.findOne({ where: { fieldId: candidate } });
      if (!existing) return candidate;
      counter += 1;
    }

    return makeCandidate(String(Date.now()).slice(-6));
  }

  // ==================== MODELS ====================

  async getAllModels() {
    return this.modelRepo.find({ order: { createdAt: 'ASC' } });
  }

  async getModelById(id: string) {
    const model = await this.modelRepo.findOne({ where: { id } });
    if (!model) {
      throw new NotFoundException(`Modello con ID ${id} non trovato`);
    }
    return model;
  }

  async createModel(dto: CreateQuestionModelDto) {
    const existing = await this.modelRepo.findOne({ where: { code: dto.code } });
    if (existing) {
      throw new ConflictException(`Esiste gia un modello con codice "${dto.code}"`);
    }
    const template = dto.importFromModelId
      ? await this.modelRepo.findOne({
          where: { id: dto.importFromModelId },
          relations: ['macroAreas', 'macroAreas.sections', 'macroAreas.sections.fields'],
        })
      : null;
    if (dto.importFromModelId && !template) {
      throw new NotFoundException(`Modello con ID ${dto.importFromModelId} non trovato`);
    }

    const model = this.modelRepo.create({
      code: dto.code,
      label: dto.label,
      description: dto.description ?? null,
      parentModelId: dto.importFromModelId ?? null,
    });
    const savedModel = await this.modelRepo.save(model);

    if (!dto.importFromModelId) {
      return savedModel;
    }
    if (!template) {
      return savedModel;
    }

    const sortedMacros = [...(template.macroAreas || [])].sort((a, b) => a.sortOrder - b.sortOrder);
    for (const macro of sortedMacros) {
      const macroCode = await this.generateUniqueMacroCode(macro.code, savedModel.code);
      const newMacro = this.macroAreaRepo.create({
        modelId: savedModel.id,
        code: macroCode,
        label: macro.label,
        color: macro.color,
        sortOrder: macro.sortOrder,
      });
      const savedMacro = await this.macroAreaRepo.save(newMacro);

      const sortedSections = [...(macro.sections || [])].sort((a, b) => a.sortOrder - b.sortOrder);
      for (const section of sortedSections) {
        const sectionCode = await this.generateUniqueSectionCode(section.code, savedModel.code);
        const newSection = this.sectionRepo.create({
          macroAreaId: savedMacro.id,
          code: sectionCode,
          title: section.title,
          description: section.description,
          sortOrder: section.sortOrder,
        });
        const savedSection = await this.sectionRepo.save(newSection);

        const sortedFields = [...(section.fields || [])].sort((a, b) => a.sortOrder - b.sortOrder);
        for (const field of sortedFields) {
          const fieldId = await this.generateUniqueFieldId(field.fieldId, savedModel.code);
          const newField = this.fieldRepo.create({
            sectionId: savedSection.id,
            fieldId,
            label: field.label,
            type: field.type,
            options: field.options,
            required: field.required,
            help: field.help,
            allowDocuments: field.allowDocuments,
            weight: field.weight,
            sortOrder: field.sortOrder,
          });
          await this.fieldRepo.save(newField);
        }
      }
    }

    return this.modelRepo.findOne({ where: { id: savedModel.id } });
  }

  /**
   * Crea un modello completo a partire da una struttura già validata
   * (macro aree → sezioni → campi), tipicamente proveniente da un import file.
   * Riusa i generatori di codici univoci: i codici nel file sono "logici"
   * (es. a, a_1) e vengono resi globalmente univoci per questo modello.
   */
  async createModelFromStructure(
    meta: { code: string; label: string; description?: string | null },
    macroAreas: ImportMacroInput[],
  ): Promise<QuestionModel> {
    const existing = await this.modelRepo.findOne({ where: { code: meta.code } });
    if (existing) {
      throw new ConflictException(`Esiste gia un modello con codice "${meta.code}"`);
    }

    const savedModel = await this.modelRepo.save(
      this.modelRepo.create({
        code: meta.code,
        label: meta.label,
        description: meta.description ?? null,
      }),
    );

    for (let mi = 0; mi < macroAreas.length; mi += 1) {
      const macro = macroAreas[mi];
      const macroCode = await this.generateUniqueMacroCode(macro.code, savedModel.code);
      const savedMacro = await this.macroAreaRepo.save(
        this.macroAreaRepo.create({
          modelId: savedModel.id,
          code: macroCode,
          label: macro.label,
          color: macro.color || DEFAULT_MACRO_COLORS[mi % DEFAULT_MACRO_COLORS.length],
          sortOrder: mi,
        }),
      );

      for (let si = 0; si < macro.sections.length; si += 1) {
        const section = macro.sections[si];
        const sectionCode = await this.generateUniqueSectionCode(section.code, savedModel.code);
        const savedSection = await this.sectionRepo.save(
          this.sectionRepo.create({
            macroAreaId: savedMacro.id,
            code: sectionCode,
            title: section.title,
            description: section.description ?? undefined,
            sortOrder: si,
          }),
        );

        for (let fi = 0; fi < section.fields.length; fi += 1) {
          const field = section.fields[fi];
          const fieldId = await this.generateUniqueFieldId(field.fieldId, savedModel.code);
          await this.fieldRepo.save(
            this.fieldRepo.create({
              sectionId: savedSection.id,
              fieldId,
              label: field.label,
              type: field.type,
              options: field.options ?? undefined,
              required: field.required ?? false,
              help: field.help ?? undefined,
              allowDocuments: field.allowDocuments ?? true,
              weight: field.weight ?? 1,
              sortOrder: fi,
            }),
          );
        }
      }
    }

    return (await this.modelRepo.findOne({ where: { id: savedModel.id } }))!;
  }

  async updateModel(id: string, dto: UpdateQuestionModelDto) {
    const model = await this.getModelById(id);
    if (model.status === 'published') {
      throw new ForbiddenException('Il modello è pubblicato e non può essere modificato. Crea una nuova versione.');
    }
    if (dto.code && dto.code !== model.code) {
      const existing = await this.modelRepo.findOne({ where: { code: dto.code } });
      if (existing) {
        throw new ConflictException(`Esiste gia un modello con codice "${dto.code}"`);
      }
    }
    Object.assign(model, dto);
    return this.modelRepo.save(model);
  }

  async deleteModel(id: string) {
    const model = await this.getModelById(id);
    if (model.status === 'published') {
      throw new ForbiddenException('Il modello è pubblicato e non può essere eliminato. Archivialo prima.');
    }
    await this.modelRepo.remove(model);
    return { message: 'Model deleted successfully' };
  }

  async publishModel(id: string) {
    const model = await this.getModelById(id);
    if (model.status === 'published') {
      throw new ConflictException('Il modello è già pubblicato');
    }
    model.status = 'published';
    return this.modelRepo.save(model);
  }

  async archiveModel(id: string) {
    const model = await this.getModelById(id);
    model.status = 'archived';
    return this.modelRepo.save(model);
  }

  async createNewModelVersion(id: string) {
    const parent = await this.modelRepo.findOne({
      where: { id },
      relations: ['macroAreas', 'macroAreas.sections', 'macroAreas.sections.fields'],
    });
    if (!parent) throw new NotFoundException(`Modello con ID ${id} non trovato`);
    if (parent.status !== 'published') {
      throw new ConflictException('Solo i modelli pubblicati possono generare una nuova versione');
    }

    const newCode = `${parent.code}_v${parent.version + 1}`;
    const existing = await this.modelRepo.findOne({ where: { code: newCode } });
    if (existing) {
      throw new ConflictException(`Una nuova versione esiste già (${newCode})`);
    }

    const newModel = this.modelRepo.create({
      code: newCode,
      label: parent.label,
      description: parent.description,
      attivo: true,
      status: 'draft',
      version: parent.version + 1,
      parentModelId: parent.id,
    });
    const savedModel = await this.modelRepo.save(newModel);

    // Deep-clone all macro areas → sections → fields
    const sortedMacros = [...(parent.macroAreas || [])].sort((a, b) => a.sortOrder - b.sortOrder);
    for (const macro of sortedMacros) {
      const macroCode = await this.generateUniqueMacroCode(macro.code, newModel.code);
      const newMacro = this.macroAreaRepo.create({
        modelId: savedModel.id,
        code: macroCode,
        label: macro.label,
        color: macro.color,
        sortOrder: macro.sortOrder,
      });
      const savedMacro = await this.macroAreaRepo.save(newMacro);

      const sortedSections = [...(macro.sections || [])].sort((a, b) => a.sortOrder - b.sortOrder);
      for (const section of sortedSections) {
        const sectionCode = await this.generateUniqueSectionCode(section.code, newModel.code);
        const newSection = this.sectionRepo.create({
          macroAreaId: savedMacro.id,
          code: sectionCode,
          title: section.title,
          description: section.description,
          sortOrder: section.sortOrder,
        });
        const savedSection = await this.sectionRepo.save(newSection);

        const sortedFields = [...(section.fields || [])].sort((a, b) => a.sortOrder - b.sortOrder);
        for (const field of sortedFields) {
          const fieldId = await this.generateUniqueFieldId(field.fieldId, newModel.code);
          const newField = this.fieldRepo.create({
            sectionId: savedSection.id,
            fieldId,
            label: field.label,
            type: field.type,
            options: field.options,
            required: field.required,
            help: field.help,
            allowDocuments: field.allowDocuments,
            weight: field.weight,
            sortOrder: field.sortOrder,
          });
          await this.fieldRepo.save(newField);
        }
      }
    }

    return this.modelRepo.findOne({ where: { id: savedModel.id } });
  }

  // ==================== MACRO AREAS ====================

  async getAllMacroAreas(modelId?: string) {
    return this.macroAreaRepo.find({
      where: modelId ? { modelId } : undefined,
      order: { sortOrder: 'ASC', id: 'ASC' },
      relations: ['sections'],
    });
  }

  async getMacroAreaById(id: number) {
    const macroArea = await this.macroAreaRepo.findOne({
      where: { id },
      relations: ['sections'],
    });
    if (!macroArea) {
      throw new NotFoundException(`Macro area con ID ${id} non trovata`);
    }
    return macroArea;
  }

  async createMacroArea(dto: CreateMacroAreaDto) {
    await this.getModelById(dto.modelId);
    // Check if code already exists
    const existing = await this.macroAreaRepo.findOne({
      where: { code: dto.code, modelId: dto.modelId },
    });
    if (existing) {
      throw new ConflictException(`Esiste gia una macro area con codice "${dto.code}"`);
    }

    const macroArea = this.macroAreaRepo.create(dto);
    return this.macroAreaRepo.save(macroArea);
  }

  async updateMacroArea(id: number, dto: UpdateMacroAreaDto) {
    const macroArea = await this.getMacroAreaById(id);

    if (dto.modelId && dto.modelId !== macroArea.modelId) {
      await this.getModelById(dto.modelId);
    }

    // Check code uniqueness if changing
    if (dto.code && dto.code !== macroArea.code) {
      const existing = await this.macroAreaRepo.findOne({
        where: { code: dto.code, modelId: dto.modelId ?? macroArea.modelId },
      });
      if (existing) {
        throw new ConflictException(`Esiste gia una macro area con codice "${dto.code}"`);
      }
    }

    Object.assign(macroArea, dto);
    return this.macroAreaRepo.save(macroArea);
  }

  async deleteMacroArea(id: number) {
    const macroArea = await this.getMacroAreaById(id);
    await this.macroAreaRepo.remove(macroArea);
    return { message: 'Macro area eliminata correttamente' };
  }

  // ==================== SECTIONS ====================

  async getAllSections() {
    return this.sectionRepo.find({
      order: { sortOrder: 'ASC', id: 'ASC' },
      relations: ['macroArea', 'fields'],
    });
  }

  async getSectionById(id: number) {
    const section = await this.sectionRepo.findOne({
      where: { id },
      relations: ['macroArea', 'fields'],
    });
    if (!section) {
      throw new NotFoundException(`Sezione con ID ${id} non trovata`);
    }
    return section;
  }

  async getSectionsByMacroArea(macroAreaId: number) {
    return this.sectionRepo.find({
      where: { macroAreaId },
      order: { sortOrder: 'ASC', id: 'ASC' },
      relations: ['fields'],
    });
  }

  async createSection(dto: CreateSectionDto) {
    // Check if macro area exists
    await this.getMacroAreaById(dto.macroAreaId);

    // Check if code already exists
    const existing = await this.sectionRepo.findOne({
      where: { code: dto.code },
    });
    if (existing) {
      throw new ConflictException(`Esiste gia una sezione con codice "${dto.code}"`);
    }

    const section = this.sectionRepo.create(dto);
    return this.sectionRepo.save(section);
  }

  async updateSection(id: number, dto: UpdateSectionDto) {
    const section = await this.getSectionById(id);

    // Check macro area exists if changing
    if (dto.macroAreaId && dto.macroAreaId !== section.macroAreaId) {
      await this.getMacroAreaById(dto.macroAreaId);
    }

    // Check code uniqueness if changing
    if (dto.code && dto.code !== section.code) {
      const existing = await this.sectionRepo.findOne({
        where: { code: dto.code },
      });
      if (existing) {
        throw new ConflictException(`Esiste gia una sezione con codice "${dto.code}"`);
      }
    }

    Object.assign(section, dto);
    return this.sectionRepo.save(section);
  }

  async deleteSection(id: number) {
    const section = await this.getSectionById(id);
    await this.sectionRepo.remove(section);
    return { message: 'Section deleted successfully' };
  }

  // ==================== FIELDS ====================

  async getAllFields() {
    return this.fieldRepo.find({
      order: { sortOrder: 'ASC', id: 'ASC' },
      relations: ['section'],
    });
  }

  async getFieldById(id: number) {
    const field = await this.fieldRepo.findOne({
      where: { id },
      relations: ['section'],
    });
    if (!field) {
      throw new NotFoundException(`Campo con ID ${id} non trovato`);
    }
    return field;
  }

  async getFieldsBySection(sectionId: number) {
    return this.fieldRepo.find({
      where: { sectionId },
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
  }

  async createField(dto: CreateFieldDto) {
    // Check if section exists
    await this.getSectionById(dto.sectionId);

    const field = this.fieldRepo.create(dto);
    return this.fieldRepo.save(field);
  }

  async updateField(id: number, dto: UpdateFieldDto) {
    const field = await this.getFieldById(id);

    // Check section exists if changing
    if (dto.sectionId && dto.sectionId !== field.sectionId) {
      await this.getSectionById(dto.sectionId);
    }

    Object.assign(field, dto);
    return this.fieldRepo.save(field);
  }

  async deleteField(id: number) {
    const field = await this.getFieldById(id);
    await this.fieldRepo.remove(field);
    return { message: 'Field deleted successfully' };
  }

  // ==================== COMPLETE STRUCTURE ====================

  // ==================== COPIA / INCOLLA ====================

  /**
   * Incolla nel modello di arrivo una copia di un'area, di una sotto-area o di
   * una serie di domande, alla posizione indicata: gli elementi successivi
   * scalano di una posizione. I codici interni degli elementi esistenti non
   * cambiano (risposte, validazioni e owner dei clienti restano collegati),
   * cambia solo l'ordine e quindi la numerazione mostrata (D2 → D3).
   * Tutto avviene in una transazione: o si incolla tutto o niente.
   */
  async pasteItems(dto: PasteQuestionsDto) {
    return this.modelRepo.manager.transaction(async (em) => {
      const modelRepo = em.getRepository(QuestionModel);
      const macroRepo = em.getRepository(QuestionMacroArea);
      const sectionRepo = em.getRepository(QuestionSection);
      const fieldRepo = em.getRepository(QuestionField);

      const model = await modelRepo.findOne({ where: { id: dto.targetModelId } });
      if (!model) throw new NotFoundException('Modello di arrivo non trovato');

      // ── Elementi di origine (sempre riletti dal database) ──────────────────
      let sourceMacro: QuestionMacroArea | null = null;
      let sourceSection: QuestionSection | null = null;
      let sourceFields: QuestionField[] = [];
      if (dto.kind === 'area') {
        if (dto.sourceIds.length !== 1) throw new BadRequestException('Si può incollare un\'area alla volta');
        sourceMacro = await macroRepo.findOne({ where: { id: dto.sourceIds[0] }, relations: ['sections', 'sections.fields'] });
        if (!sourceMacro) throw new NotFoundException('Area di origine non trovata');
        sourceFields = this.sortBy(sourceMacro.sections || []).flatMap((s) => this.sortBy(s.fields || []));
      } else if (dto.kind === 'section') {
        if (dto.sourceIds.length !== 1) throw new BadRequestException('Si può incollare una sotto-area alla volta');
        sourceSection = await sectionRepo.findOne({ where: { id: dto.sourceIds[0] }, relations: ['fields'] });
        if (!sourceSection) throw new NotFoundException('Sotto-area di origine non trovata');
        sourceFields = this.sortBy(sourceSection.fields || []);
      } else {
        const found = await fieldRepo.find({ where: { id: In(dto.sourceIds) } });
        if (found.length !== new Set(dto.sourceIds).size) throw new NotFoundException('Una o più domande di origine non esistono più');
        const byId = new Map(found.map((f) => [f.id, f]));
        sourceFields = Array.from(new Set(dto.sourceIds)).map((id) => byId.get(id)!);
      }

      const newFieldIds = await this.validatePastedFieldIds(fieldRepo, sourceFields, dto.fieldIds);

      const copyField = (field: QuestionField, sectionId: number, sortOrder: number) =>
        fieldRepo.save(fieldRepo.create({
          sectionId,
          fieldId: newFieldIds.get(field.id)!,
          label: field.label,
          type: field.type,
          options: field.options,
          required: field.required,
          help: field.help,
          allowDocuments: field.allowDocuments,
          weight: field.weight,
          sortOrder,
        }));

      // ── Inserimento ─────────────────────────────────────────────────────────
      if (dto.kind === 'area') {
        const siblings = await macroRepo.find({ where: { modelId: model.id }, order: { sortOrder: 'ASC', id: 'ASC' } });
        const code = await this.allocateCode(macroRepo, 10, (i) =>
          `${this.sanitizeCode(model.code) || 'm'}_${this.lastLetter(sourceMacro!.code)}${i ? i : ''}`);
        const macro = await macroRepo.save(macroRepo.create({
          modelId: model.id,
          code,
          label: sourceMacro!.label,
          color: sourceMacro!.color,
          sortOrder: 0,
        }));
        await this.reorder(macroRepo, siblings, macro, dto.position, 0);
        let sectionIndex = 0;
        for (const s of this.sortBy(sourceMacro!.sections || [])) {
          sectionIndex += 1;
          const section = await sectionRepo.save(sectionRepo.create({
            macroAreaId: macro.id,
            code: await this.allocateSectionCode(sectionRepo, macro.code, sectionIndex),
            title: s.title,
            description: s.description,
            sortOrder: sectionIndex - 1,
          }));
          let i = 0;
          for (const f of this.sortBy(s.fields || [])) await copyField(f, section.id, i++);
        }
        return { kind: dto.kind, macroAreaId: macro.id };
      }

      if (dto.kind === 'section') {
        const target = await macroRepo.findOne({ where: { id: dto.targetMacroAreaId, modelId: model.id } });
        if (!target) throw new BadRequestException('Scegli l\'area del modello di arrivo in cui incollare la sotto-area');
        const siblings = await sectionRepo.find({ where: { macroAreaId: target.id }, order: { sortOrder: 'ASC', id: 'ASC' } });
        const base = siblings.length ? Math.min(...siblings.map((s) => s.sortOrder)) : 0;
        const section = await sectionRepo.save(sectionRepo.create({
          macroAreaId: target.id,
          code: await this.allocateSectionCode(sectionRepo, target.code, siblings.length + 1),
          title: sourceSection!.title,
          description: sourceSection!.description,
          sortOrder: base,
        }));
        await this.reorder(sectionRepo, siblings, section, dto.position, base);
        let i = 0;
        for (const f of sourceFields) await copyField(f, section.id, i++);
        return { kind: dto.kind, sectionId: section.id };
      }

      const targetSection = await sectionRepo.findOne({ where: { id: dto.targetSectionId }, relations: ['macroArea'] });
      if (!targetSection || targetSection.macroArea?.modelId !== model.id) {
        throw new BadRequestException('Scegli la sotto-area del modello di arrivo in cui incollare le domande');
      }
      const siblings = await fieldRepo.find({ where: { sectionId: targetSection.id }, order: { sortOrder: 'ASC', id: 'ASC' } });
      const pasted: QuestionField[] = [];
      for (const f of sourceFields) pasted.push(await copyField(f, targetSection.id, 0));
      const ordered = [...siblings];
      ordered.splice(Math.min(dto.position, siblings.length), 0, ...pasted);
      await this.saveOrder(fieldRepo, ordered, 0);
      return { kind: dto.kind, sectionId: targetSection.id, fieldIds: pasted.map((f) => f.fieldId) };
    });
  }

  /** Tutti i field_Id esistenti: il database li vuole unici su TUTTI i modelli. */
  async listAllFieldIds(): Promise<string[]> {
    const rows: Array<{ fieldId: string }> = await this.fieldRepo
      .createQueryBuilder('f')
      .select('f.fieldId', 'fieldId')
      .getRawMany();
    return rows.map((r) => r.fieldId);
  }

  /** Controlla i field_Id scelti: formato, unici tra loro e in tutti i modelli (indice unico nel DB). */
  private async validatePastedFieldIds(
    fieldRepo: Repository<QuestionField>,
    sourceFields: QuestionField[],
    requested: Record<string, string>,
  ): Promise<Map<number, string>> {
    const rows: Array<{ fieldId: string }> = await fieldRepo
      .createQueryBuilder('f')
      .select('f.fieldId', 'fieldId')
      .getRawMany();
    const used = new Set(rows.map((r) => r.fieldId.toLowerCase()));
    const chosen = new Map<number, string>();
    const errors: string[] = [];
    for (const field of sourceFields) {
      const value = (requested?.[String(field.id)] || '').trim();
      const name = `"${field.label}"`;
      if (!value) errors.push(`${name}: field_Id mancante.`);
      else if (!/^[A-Za-z0-9_]+$/.test(value)) errors.push(`${name}: "${value}" può contenere solo lettere, numeri e _.`);
      else if (value.length > 100) errors.push(`${name}: field_Id troppo lungo (max 100 caratteri).`);
      else if (used.has(value.toLowerCase())) errors.push(`${name}: "${value}" è già usato (in questo o in un altro modello) oppure ripetuto.`);
      else {
        used.add(value.toLowerCase());
        chosen.set(field.id, value);
      }
    }
    if (errors.length) throw new BadRequestException(`field_Id non validi: ${errors.join(' ')}`);
    return chosen;
  }

  /** Inserisce `item` alla posizione indicata e rinumera l'ordine dei fratelli. */
  private async reorder<T extends { id: number; sortOrder: number }>(
    repo: Repository<T>,
    siblings: T[],
    item: T,
    position: number,
    base: number,
  ) {
    const ordered = siblings.filter((s) => s.id !== item.id);
    ordered.splice(Math.min(position, ordered.length), 0, item);
    await this.saveOrder(repo, ordered, base);
  }

  private async saveOrder<T extends { id: number; sortOrder: number }>(repo: Repository<T>, ordered: T[], base: number) {
    for (let i = 0; i < ordered.length; i += 1) {
      if (ordered[i].sortOrder !== base + i) {
        ordered[i].sortOrder = base + i;
        await repo.save(ordered[i] as any);
      }
    }
  }

  private sortBy<T extends { sortOrder: number; id: number }>(items: T[]): T[] {
    return [...items].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }

  private lastLetter(code: string): string {
    const letters = (code || '').toLowerCase().match(/[a-z]/g);
    return letters ? letters[letters.length - 1] : 'x';
  }

  /** Primo codice libero tra i candidati (controllato nella stessa transazione). */
  private async allocateCode<T extends { code: string }>(
    repo: Repository<T>,
    maxLength: number,
    candidate: (attempt: number) => string,
  ): Promise<string> {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const raw = candidate(attempt);
      const code = raw.length <= maxLength ? raw : raw.slice(raw.length - maxLength);
      if (!(await repo.findOne({ where: { code } as any }))) return code;
    }
    throw new ConflictException('Impossibile generare un codice univoco');
  }

  /** Codice sotto-area <codice area>_<n> (colonna varchar(20)). */
  private allocateSectionCode(sectionRepo: Repository<QuestionSection>, macroCode: string, startNumber: number) {
    const maxLength = 20;
    return this.allocateCode(sectionRepo, maxLength, (attempt) => {
      const suffix = `_${startNumber + attempt}`;
      return `${macroCode.slice(0, maxLength - suffix.length)}${suffix}`;
    });
  }

  async getCompleteStructure(modelId?: string) {
    const macroAreas = await this.macroAreaRepo.find({
      where: modelId ? { modelId } : undefined,
      order: { sortOrder: 'ASC', id: 'ASC' },
      relations: ['sections', 'sections.fields'],
    });

    return macroAreas.map((macro) => ({
      ...macro,
      sections: macro.sections
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((section) => ({
          ...section,
          fields: section.fields.sort((a, b) => a.sortOrder - b.sortOrder),
        })),
    }));
  }
}
