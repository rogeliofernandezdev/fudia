import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import Ajv from "ajv";
import YAML from "js-yaml";

const path=new URL("../../foods-backend/api/fudia-external-integrations.v1.yaml",import.meta.url);
const spec=YAML.load(readFileSync(path,"utf8"));
const schemaValidator=new Ajv({allErrors:true});

test("el contrato público v1 documenta proveedor, autenticación y todos los parámetros de ruta",()=>{
  assert.equal(spec.openapi,"3.1.0");
  assert.match(spec.info.version,/^1\./);
  for(const [path,methods] of Object.entries(spec.paths)) {
    for(const operation of Object.values(methods)) {
      assert.ok(["provider","fudia"].includes(operation["x-implemented-by"]),path);
      assert.ok(operation["x-direction"],path);
      for(const [scheme] of operation.security.flatMap((entry)=>Object.entries(entry))){
        assert.ok(spec.components.securitySchemes[scheme],path);
      }
      for(const [,param] of path.matchAll(/\{([^}]+)\}/g)){
        assert.ok(operation.parameters?.some(({name,required})=>name===param&&required),path);
      }
      assert.ok(operation.responses["401"] && operation.responses["503"],path);
    }
  }
});

test("ejemplos de contrato válidos y rechazos documentados cumplen el esquema",()=>{
  let accepted=0,rejected=0;
  for(const methods of Object.values(spec.paths)) {
    for(const operation of Object.values(methods)) {
      const examples=[operation.requestBody,...Object.values(operation.responses)];
      for(const content of examples) {
        const json=content?.content?.["application/json"];
        if(!json) continue;
        const validate=schemaValidator.compile({...json.schema,components:spec.components});
        if(json.example!==undefined) {
          assert.ok(validate(json.example), JSON.stringify(validate.errors));
          accepted++;
        }
        if(content["x-invalid-example"]!==undefined) {
          assert.equal(validate(content["x-invalid-example"]),false,operation.operationId);
          rejected++;
        }
      }
    }
  }
  assert.ok(accepted>=10 && rejected>=5);
});
