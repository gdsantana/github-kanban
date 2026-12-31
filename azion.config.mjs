/**
 * This file was automatically generated based on your preset configuration.
 *
 * For better type checking and IntelliSense:
 * 1. Install azion config as dev dependency:
 *    npm install -D @aziontech/config
 *
 * 2. Use defineConfig:
 *    import { defineConfig } from '@aziontech/config'
 *
 * 3. Replace the configuration with defineConfig:
 *    export default defineConfig({
 *      // Your configuration here
 *    })
 *
 * For more configuration options, visit:
 * https://github.com/aziontech/lib/tree/main/packages/config
 */

export default {
  version: 6,
  build: {
    preset: 'react',
    polyfills: true
  },
  storage: [
    {
      name: 'github-kanban',
      prefix: '20261231002745',
      dir: './.edge/assets',
      workloadsAccess: 'read_only'
    }
  ],
  connectors: [
    {
      name: 'github-kanban',
      type: 'storage',
      attributes: {
        bucket: 'github-kanban',
        prefix: '20261231002745'
      }
    }
  ],
  applications: [
    {
      name: 'github-kanban',
      cache: [
        {
          name: 'github-kanban',
          browser: {
            maxAgeSeconds: 7200
          },
          edge: {
            maxAgeSeconds: 7200
          }
        }
      ],
      rules: {
        request: [
          {
            name: 'Deliver Static Assets and Set Cache Policy',
            description:
              'Deliver static assets directly from storage and set cache policy',
            criteria: [
              [
                {
                  variable: '${uri}',
                  conditional: 'if',
                  operator: 'matches',
                  argument:
                    '\.(jpg|jpeg|png|gif|bmp|webp|svg|ico|ttf|otf|woff|woff2|eot|pdf|doc|docx|xls|xlsx|ppt|pptx|mp4|webm|mp3|wav|ogg|css|js|json|xml|html|txt|csv|zip|rar|7z|tar|gz|webmanifest|map|md|yaml|yml)$'
                }
              ]
            ],
            behaviors: [
              {
                type: 'set_connector',
                attributes: {
                  value: 'github-kanban'
                }
              },
              {
                type: 'set_cache_policy',
                attributes: {
                  value: 'github-kanban'
                }
              },
              {
                type: 'deliver'
              }
            ]
          },
          {
            name: 'Redirect to index.html',
            description:
              'Handle all routes by rewriting to index.html for client-side routing',
            criteria: [
              [
                {
                  variable: '${uri}',
                  conditional: 'if',
                  operator: 'matches',
                  argument: '^\/'
                }
              ]
            ],
            behaviors: [
              {
                type: 'set_connector',
                attributes: {
                  value: 'github-kanban'
                }
              },
              {
                type: 'rewrite_request',
                attributes: {
                  value: '/index.html'
                }
              }
            ]
          }
        ],
        response: []
      }
    }
  ],
  environments: [
    {
      name: 'Production',
      deploymentPolicy: 'single_version'
    }
  ],
  deployments: [
    {
      name: 'github-kanban',
      bindingPolicy: 'FLEXIBLE'
    }
  ],
  workloads: [
    {
      name: 'github-kanban',
      infrastructure: 1,
      bindings: [
        {
          environment: 'Production',
          deployment: 'github-kanban'
        }
      ]
    }
  ]
}
