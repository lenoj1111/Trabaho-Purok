const readline = require('readline');
const bcrypt = require('bcryptjs');
const { sql, getPool } = require('../db');

async function ask(rl, prompt) {
  return new Promise(resolve => rl.question(prompt, resolve));
}

function askPassword(rl) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    return ask(rl, 'Password (at least 10 characters): ');
  }
  return new Promise((resolve, reject) => {
    let password = '';
    process.stdout.write('Password (at least 10 characters): ');
    input.setEncoding('utf8');
    input.setRawMode(true);
    input.resume();
    const onData = character => {
      if (character === '\u0003') {
        cleanup();
        reject(new Error('Password input cancelled.'));
      } else if (character === '\r' || character === '\n') {
        cleanup();
        resolve(password);
      } else if (character === '\u007f' || character === '\b') {
        password = password.slice(0, -1);
      } else {
        password += character;
      }
    };
    const cleanup = () => {
      input.off('data', onData);
      input.setRawMode(false);
      process.stdout.write('\n');
    };
    input.on('data', onData);
  });
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let pool;
  try {
    const firstName = (await ask(rl, 'First name: ')).trim();
    const lastName = (await ask(rl, 'Last name: ')).trim();
    const email = (await ask(rl, 'Email: ')).trim().toLowerCase();
    const password = await askPassword(rl);
    if (!firstName || !lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        password.length < 10 || password.length > 200) {
      throw new Error('Provide valid names, email, and a password between 10 and 200 characters.');
    }

    pool = await getPool();
    const configuredBarangayId = process.env.DEFAULT_BARANGAY_ID
      ? Number(process.env.DEFAULT_BARANGAY_ID)
      : null;
    if (configuredBarangayId !== null &&
        (!Number.isInteger(configuredBarangayId) || configuredBarangayId < 1)) {
      throw new Error('DEFAULT_BARANGAY_ID must be a positive integer.');
    }
    const barangayResult = await pool.request()
      .input('BarangayID', sql.Int, configuredBarangayId)
      .query(`
        SELECT TOP (1) BarangayID
        FROM Barangays
        WHERE @BarangayID IS NULL OR BarangayID=@BarangayID
        ORDER BY BarangayID
      `);
    const barangayId = barangayResult.recordset[0] && barangayResult.recordset[0].BarangayID;
    if (!barangayId) {
      throw new Error(configuredBarangayId
        ? 'DEFAULT_BARANGAY_ID does not match an existing barangay.'
        : 'No barangay records found. Add a barangay before creating staff.');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const result = await pool.request()
      .input('BarangayID', sql.Int, barangayId)
      .input('FirstName', sql.NVarChar(100), firstName)
      .input('LastName', sql.NVarChar(100), lastName)
      .input('Email', sql.NVarChar(255), email)
      .input('PasswordHash', sql.NVarChar(255), passwordHash)
      .query(`
        INSERT INTO Users (BarangayID, FirstName, LastName, Email, PasswordHash, Role, IsVerified)
        OUTPUT INSERTED.UserID
        VALUES (@BarangayID, @FirstName, @LastName, @Email, @PasswordHash, 'BarangayStaff', 1)
      `);
    console.log(`Created BarangayStaff account with user ID ${result.recordset[0].UserID}.`);
  } finally {
    rl.close();
    if (pool) await pool.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
