// examples.js — ready-to-paste sample manifests for the "try an example" buttons.

export const EXAMPLES = {
  'npm-clean': {
    label: 'npm — all permissive',
    format: 'package-json',
    text: JSON.stringify(
      {
        name: 'my-saas',
        version: '1.0.0',
        dependencies: {
          react: '^18.2.0',
          express: '^4.18.2',
          axios: '^1.6.0',
          zod: '^3.22.0',
        },
        devDependencies: {
          vite: '^5.0.0',
          typescript: '^5.3.0',
        },
      },
      null,
      2,
    ),
  },
  'npm-risky': {
    label: 'npm — with a GPL/AGPL landmine',
    format: 'package-lock',
    text: JSON.stringify(
      {
        name: 'my-app',
        version: '1.0.0',
        lockfileVersion: 3,
        packages: {
          '': { name: 'my-app', version: '1.0.0' },
          'node_modules/lodash': { version: '4.17.21', license: 'MIT' },
          'node_modules/chart.js': { version: '4.4.0', license: 'MIT' },
          'node_modules/canvas': { version: '2.11.2', license: '(MIT AND Apache-2.0)' },
          'node_modules/sharp': { version: '0.33.0', license: 'Apache-2.0' },
          'node_modules/some-gpl-lib': { version: '1.2.0', license: 'GPL-3.0-only' },
          'node_modules/network-tool': { version: '0.9.0', license: 'AGPL-3.0-or-later' },
          'node_modules/dual-licensed': { version: '2.0.0', license: 'MIT OR GPL-2.0-only' },
          'node_modules/mystery-pkg': { version: '0.0.1', license: 'SEE LICENSE IN LICENSE.txt' },
          'node_modules/private-thing': { version: '1.0.0', license: 'UNLICENSED' },
        },
      },
      null,
      2,
    ),
  },
  'pip-clean': {
    label: 'pip — typical web app',
    format: 'requirements',
    text: [
      '# production deps',
      'fastapi==0.109.0',
      'uvicorn[standard]>=0.27.0',
      'pydantic==2.5.3',
      'sqlalchemy>=2.0.0',
      'httpx',
      'python-dotenv==1.0.0',
    ].join('\n'),
  },
  'pip-risky': {
    label: 'pip — with copyleft DB drivers',
    format: 'requirements',
    text: [
      'django==5.0.1',
      'psycopg2-binary==2.9.9   # LGPL',
      'mysqlclient==2.2.0       # GPL!',
      'requests==2.31.0',
      'PyQt5==5.15.10           # GPL!',
      'obscure-internal-pkg==0.1.0',
    ].join('\n'),
  },
};
