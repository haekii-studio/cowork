import { Module } from "@nestjs/common";
import { FoundationOntologyController } from "./application/foundation-ontology.controller";
import { OntologyController } from "./application/ontology.controller";
import { OntologyFacadeImpl } from "./application/ontology.facade.impl";
import { ONTOLOGY_QUERY_TOKEN } from "./application/ontology.query";
import { OntologyService } from "./application/ontology.service";
import { KbProposalController } from "./application/proposal/kb-proposal.controller";
import { KbProposalService } from "./application/proposal/kb-proposal.service";
import { KbSchemaController } from "./application/schema/kb-schema.controller";
import { KbSchemaService } from "./application/schema/kb-schema.service";
import { ONTOLOGY_REPOSITORY_TOKEN } from "./domain/ontology.repository";
import { KB_PROPOSAL_REPOSITORY_TOKEN } from "./domain/proposal/kb-proposal.repository";
import { KB_SCHEMA_REPOSITORY_TOKEN } from "./domain/schema/kb-schema.repository";
import { ExternalImpactRegistry } from "./external-impact.registry";
import { DrizzleKbProposalRepository } from "./infrastructure/drizzle-kb-proposal.repository";
import { DrizzleKbSchemaRepository } from "./infrastructure/drizzle-kb-schema.repository";
import { DrizzleOntologyQuery } from "./infrastructure/drizzle-ontology.query";
import { DrizzleOntologyRepository } from "./infrastructure/drizzle-ontology.repository";
import {
  EXTERNAL_IMPACT_REGISTRY_TOKEN,
  ONTOLOGY_FACADE_TOKEN,
} from "./ontology.facade";

@Module({
  controllers: [
    OntologyController,
    FoundationOntologyController,
    KbSchemaController,
    KbProposalController,
  ],
  providers: [
    { provide: EXTERNAL_IMPACT_REGISTRY_TOKEN, useClass: ExternalImpactRegistry },
    { provide: ONTOLOGY_REPOSITORY_TOKEN, useClass: DrizzleOntologyRepository },
    { provide: KB_SCHEMA_REPOSITORY_TOKEN, useClass: DrizzleKbSchemaRepository },
    { provide: KB_PROPOSAL_REPOSITORY_TOKEN, useClass: DrizzleKbProposalRepository },
    { provide: ONTOLOGY_QUERY_TOKEN, useClass: DrizzleOntologyQuery },
    OntologyService,
    KbSchemaService,
    KbProposalService,
    { provide: ONTOLOGY_FACADE_TOKEN, useClass: OntologyFacadeImpl },
  ],
  exports: [ONTOLOGY_FACADE_TOKEN, EXTERNAL_IMPACT_REGISTRY_TOKEN],
})
export class OntologyModule {}
