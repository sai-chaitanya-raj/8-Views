
require('dotenv').config();

const prisma = require('./lib/prisma');

async function main() {
  try {
    await prisma.$connect();

    console.log('Database connected successfully!');

    const result = await prisma.$queryRaw`SELECT 1`;

    console.log('Database query successful:', result);
  } catch (error) {
    console.error('Database connection failed:', error);
  } finally {
    await prisma.$disconnect();
  }
}

main();
