'use strict';
const SwaggerParser = require('@apidevtools/swagger-parser');
const spec = require('../src/docs/openapi');

SwaggerParser.validate(JSON.parse(JSON.stringify(spec)))
  .then(() => console.log('OpenAPI spec is valid'))
  .catch((e) => { console.error(e.message); process.exit(1); });
