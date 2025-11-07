import express from 'express';
import mongoose from 'mongoose';
import authRoutes from './routes/authRoutes';
import * as dotenv from 'dotenv';
dotenv.config();
import swaggerUi from 'swagger-ui-express';
import YAML from 'yamljs';
import compression from 'compression';
import rootRoutes from './routes';
import { errorHandler } from './middleware/errorHandler';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';

const PORT = process.env.PORT;
const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  throw new Error('MONGO_URI environment variable is missing');
}

const app = express();

app.use(compression());
app.use(express.json());
app.use('/', rootRoutes);
app.use('/api/v1', authRoutes);
app.use(errorHandler);

app.use(helmet());
app.use(cors());
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 200,
    standardHeaders: true,
    legacyHeaders: false
  })
);

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

const swaggerDocument = YAML.load('./docs/openapi.yaml');
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

mongoose
  .connect(MONGO_URI)
  .then(() => {
    console.log('MongoDB connected');
    app.listen(PORT, () => console.log(`API up on port ${PORT}`));
  })
  .catch((err) => {
    console.error('Mongo connection error', err);
    process.exit(1);
  });
