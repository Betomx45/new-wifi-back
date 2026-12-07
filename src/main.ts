import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  // Habilitar CORS para permitir comunicación con el frontend
  app.enableCors({
    origin: [process.env.FRONTEND_ORIGIN || 'http://localhost:4200'],
    credentials: true,
  });

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`
#################################################################
#                                                               #
#                      NEW WIFI API                             #
#       Running on http://localhost:${port}                        #
#                                                               #
#       Integration status: /api/integrations/status            #
#                                                               #
#       API Status: http://localhost:${port}/api/status            #
#                                                               #
#################################################################
  `);
}
bootstrap();
