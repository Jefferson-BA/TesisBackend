import { join } from 'node:path';
import 'dotenv/config';
import { DataSource } from 'typeorm';
import { databaseOptions } from './src/common/config/database.config';

const extension = __filename.endsWith('.ts') ? 'ts' : 'js';
const entities = [join(__dirname, 'src', '**', '*.entity.' + extension)];
const migrations = [join(__dirname, 'src', 'migrations', '*.' + extension)];
export default new DataSource({
  ...databaseOptions((key) => process.env[key]),
  entities,
  migrations,
  synchronize: false,
});
