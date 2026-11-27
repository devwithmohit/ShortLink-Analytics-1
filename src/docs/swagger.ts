export const swaggerDocument = {
  openapi: '3.0.3',
  info: {
    title: 'ShortLink Analytics Platform API',
    version: '1.0.0',
    description:
      'High-performance URL shortener and real-time telemetry analytics platform with Redis caching, JWT & API Key authentication, and background worker queues.',
    contact: {
      name: 'API Engineering Team',
      email: 'msrawat.devops@gmail.com'
    }
  },
  servers: [
    {
      url: '/',
      description: 'Current Environment'
    }
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT'
      },
      ApiKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Api-Key'
      }
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: { type: 'string' },
          message: { type: 'string' },
          details: { type: 'array', items: { type: 'object' } }
        }
      },
      ShortUrl: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          originalUrl: { type: 'string' },
          shortCode: { type: 'string' },
          customAlias: { type: 'string' },
          clicksCount: { type: 'number' },
          isEnabled: { type: 'boolean' },
          expiresAt: { type: 'string' },
          isPasswordProtected: { type: 'boolean' },
          createdAt: { type: 'string' }
        }
      }
    }
  },
  paths: {
    '/health': {
      get: {
        tags: ['Observability'],
        summary: 'System health probe',
        responses: { 200: { description: 'Healthy system status' } }
      }
    },
    '/ready': {
      get: {
        tags: ['Observability'],
        summary: 'Readiness probe',
        responses: { 200: { description: 'Connected dependencies' } }
      }
    },
    '/api/auth/register': {
      post: {
        tags: ['Authentication'],
        summary: 'Register new user account',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'password'],
                properties: {
                  name: { type: 'string', example: 'Alex Developer' },
                  email: { type: 'string', example: 'alex@example.com' },
                  password: { type: 'string', example: 'Password123' }
                }
              }
            }
          }
        },
        responses: { 201: { description: 'Registration successful' } }
      }
    },
    '/api/auth/login': {
      post: {
        tags: ['Authentication'],
        summary: 'Authenticate and retrieve JWT tokens',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', example: 'demo@slk.io' },
                  password: { type: 'string', example: 'password' }
                }
              }
            }
          }
        },
        responses: { 200: { description: 'Login successful' } }
      }
    },
    '/api/auth/logout': {
      post: {
        tags: ['Authentication'],
        summary: 'Logout and revoke active JWT session',
        security: [{ BearerAuth: [] }],
        responses: { 200: { description: 'Session revoked successfully' } }
      }
    },
    '/api/auth/refresh': {
      post: {
        tags: ['Authentication'],
        summary: 'Exchange refresh token for fresh access token',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['refreshToken'],
                properties: { refreshToken: { type: 'string' } }
              }
            }
          }
        },
        responses: { 200: { description: 'Token refreshed' } }
      }
    },
    '/api/url': {
      post: {
        tags: ['URLs'],
        summary: 'Create short URL (Supports Bearer JWT or X-Api-Key)',
        security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['originalUrl'],
                properties: {
                  originalUrl: { type: 'string', example: 'https://docs.docker.com/engine/' },
                  customAlias: { type: 'string', example: 'docker-docs' },
                  expiresAt: { type: 'string', example: '2027-01-01T00:00:00.000Z' },
                  password: { type: 'string', example: 'secret123' }
                }
              }
            }
          }
        },
        responses: { 201: { description: 'URL created' } }
      },
      get: {
        tags: ['URLs'],
        summary: 'List and filter short URLs with pagination',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 10 } }
        ],
        responses: { 200: { description: 'List of URLs' } }
      }
    },
    '/{shortCode}': {
      get: {
        tags: ['Redirection'],
        summary: 'High-performance HTTP 302 redirect with asynchronous analytics',
        parameters: [{ name: 'shortCode', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          302: { description: 'Redirecting to destination URL' },
          404: { description: 'Short link not found' },
          410: { description: 'Link expired or disabled' }
        }
      }
    },
    '/api/analytics/{urlId}': {
      get: {
        tags: ['Analytics'],
        summary: 'Retrieve detailed click analytics and daily/weekly/monthly aggregations',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'urlId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Detailed URL telemetry' } }
      }
    },
    '/api/dashboard/stats': {
      get: {
        tags: ['Analytics'],
        summary: 'Get dashboard summary metrics and click logs',
        security: [{ BearerAuth: [] }],
        responses: { 200: { description: 'Dashboard metrics' } }
      }
    },
    '/api/apikeys': {
      get: {
        tags: ['Developer API Keys'],
        summary: 'List user developer API keys',
        security: [{ BearerAuth: [] }],
        responses: { 200: { description: 'List of API keys' } }
      },
      post: {
        tags: ['Developer API Keys'],
        summary: 'Generate a new developer API key',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: { name: { type: 'string', example: 'Production Bot' } }
              }
            }
          }
        },
        responses: { 201: { description: 'Key generated' } }
      }
    }
  }
};
