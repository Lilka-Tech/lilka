import { Test } from '/Users/caleul/Documents/Work/Projects/lilka/node_modules/@nestjs/testing';
import { DatabaseReadinessService } from '/Users/caleul/Documents/Work/Projects/lilka/src/server/shared/modules/runtime/database-readiness.service';
import { LocalBootstrapState } from '/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/database/local-bootstrap-state.service';
const original=Test.createTestingModule.bind(Test);
Test.createTestingModule=((metadata:any,options:any)=>original({...metadata,providers:[...(metadata.providers??[]),DatabaseReadinessService,LocalBootstrapState]},options)) as any;
