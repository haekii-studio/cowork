import { Module } from "@nestjs/common";
import { FoundationOntologyController } from "./application/foundation-ontology.controller";
import { OntologyController } from "./application/ontology.controller";
import { OntologyFacadeImpl } from "./application/ontology.facade.impl";
import { ONTOLOGY_QUERY_TOKEN } from "./application/ontology.query";
import { OntologyService } from "./application/ontology.service";
import { ONTOLOGY_REPOSITORY_TOKEN } from "./domain/ontology.repository";
import { DrizzleOntologyQuery } from "./infrastructure/drizzle-ontology.query";
import { DrizzleOntologyRepository } from "./infrastructure/drizzle-ontology.repository";
import { ExternalImpactRegistry } from "./external-impact.registry";
import {
  EXTERNAL_IMPACT_REGISTRY_TOKEN,
  ONTOLOGY_FACADE_TOKEN,
} from "./ontology.facade";

@Module({
  controllers: [OntologyController, FoundationOntologyController],
  providers: [
    { provide: EXTERNAL_IMPACT_REGISTRY_TOKEN, useClass: ExternalImpactRegistry },
    { provide: ONTOLOGY_REPOSITORY_TOKEN, useClass: DrizzleOntologyRepository },
    { provide: ONTOLOGY_QUERY_TOKEN, useClass: DrizzleOntologyQuery },
    OntologyService,
    { provide: ONTOLOGY_FACADE_TOKEN, useClass: OntologyFacadeImpl },
  ],
  exports: [ONTOLOGY_FACADE_TOKEN, EXTERNAL_IMPACT_REGISTRY_TOKEN],
})
export class OntologyModule {}
