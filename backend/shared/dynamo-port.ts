import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  type BatchWriteCommandInput,
  type BatchWriteCommandOutput,
  DynamoDBDocumentClient,
  QueryCommand,
  type QueryCommandInput,
  type QueryCommandOutput,
  TransactWriteCommand,
  type TransactWriteCommandInput,
  type TransactWriteCommandOutput,
} from '@aws-sdk/lib-dynamodb';

/**
 * Frontera de E/S con DynamoDB: las tres unicas operaciones que usa el juego
 * (Requisito 21.2). `dynamo-client.ts` construye los inputs y este puerto los envia,
 * de modo que los tests inyectan un doble sin tocar AWS.
 */
export interface DynamoPort {
  query(input: QueryCommandInput): Promise<QueryCommandOutput>;
  batchWrite(input: BatchWriteCommandInput): Promise<BatchWriteCommandOutput>;
  transactWrite(input: TransactWriteCommandInput): Promise<TransactWriteCommandOutput>;
}

const TABLE_NAME_ENV = 'SESSIONS_TABLE_NAME';
const REGION_ENV = 'AWS_REGION';

/** Configuracion solo por entorno: ni el nombre de tabla ni la region van en el codigo. */
export function readTableName(env: NodeJS.ProcessEnv = process.env): string {
  return readRequiredEnv(env, TABLE_NAME_ENV);
}

export function readRegion(env: NodeJS.ProcessEnv = process.env): string {
  return readRequiredEnv(env, REGION_ENV);
}

function readRequiredEnv(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (value === undefined || value === '') {
    throw new Error(`Falta la variable de entorno ${key}`);
  }
  return value;
}

export function createDocumentPort(): DynamoPort {
  const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({ region: readRegion() }), {
    marshallOptions: { removeUndefinedValues: true },
  });

  return {
    query: (input) => documentClient.send(new QueryCommand(input)),
    batchWrite: (input) => documentClient.send(new BatchWriteCommand(input)),
    transactWrite: (input) => documentClient.send(new TransactWriteCommand(input)),
  };
}
