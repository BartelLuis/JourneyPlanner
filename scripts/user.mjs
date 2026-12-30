import { hashPassword, verifyPassword } from '../server/auth.mjs'
import { UserStore } from '../server/store.mjs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'

/* Verwaltung der Nutzer (CLI, kein externes Paket nötig):
 *   npm run user -- list
 *   npm run user -- add <name>
 *   npm run user -- passwd <name>
 *   npm run user -- remove <name>
 */

function question(rl, prompt) {
  return new Promise((done) => rl.question(prompt, done))
}

function questionHidden(rl, prompt) {
  return new Promise((done) => {
    const original = rl._writeToOutput
    rl._writeToOutput = (chunk) => {
      rl.output.write(/[\r\n]/.test(String(chunk)) ? chunk : '*')
    }
    rl.question(prompt, (answer) => {
      rl._writeToOutput = original
      rl.output.write('\n')
      done(answer)
    })
  })
}

/** Liest das neue Passwort – interaktiv versteckt oder via JP_PASSWORD
 *  (nützlich für Skripte/Deployment; landet ggf. in der Shell-Historie). */
async function readNewPassword(rl, username) {
  if (process.env.JP_PASSWORD) {
    return process.env.JP_PASSWORD
  }
  const password = await questionHidden(rl, `Passwort für ${username}: `)
  const confirm = await questionHidden(rl, 'Passwort wiederholen: ')
  if (password !== confirm) {
    throw new Error('Passwörter stimmen nicht überein.')
  }
  return password
}

async function main() {
  const command = process.argv[2]
  const username = process.argv[3]
  const store = new UserStore(resolve(process.env.DATA_DIR ?? 'data'))

  if (command === 'list') {
    const names = store.usernames
    if (names.length === 0) {
      console.log('Noch keine Nutzer vorhanden.')
    } else {
      for (const name of names) console.log(` - ${name}`)
    }
    return
  }

  if (command === 'add') {
    if (!username) {
      console.error('Nutzung: npm run user -- add <name>')
      process.exit(1)
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    try {
      if (store.get(username)) {
        console.error(`Nutzer „${username}" existiert bereits – zum Ändern: npm run user -- passwd ${username}`)
        process.exit(1)
      }
      const password = await readNewPassword(rl, username)
      if (password.length < 8) {
        console.error('Passwort muss mindestens 8 Zeichen haben.')
        process.exit(1)
      }
      store.setPassword(username, await hashPassword(password))
      console.log(`✓ Nutzer „${username}" angelegt.`)
    } finally {
      rl.close()
    }
    return
  }

  if (command === 'passwd') {
    if (!username) {
      console.error('Nutzung: npm run user -- passwd <name>')
      process.exit(1)
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    try {
      const user = store.get(username)
      if (!user) {
        console.error(`Nutzer „${username}" existiert nicht.`)
        process.exit(1)
      }
      if (process.env.JP_PASSWORD_OLD && process.env.JP_PASSWORD) {
        if (!(await verifyPassword(process.env.JP_PASSWORD_OLD, user.hash))) {
          console.error('Aktuelles Passwort ist falsch.')
          process.exit(1)
        }
      } else {
        const old = await questionHidden(rl, 'Aktuelles Passwort: ')
        if (!(await verifyPassword(old, user.hash))) {
          console.error('Aktuelles Passwort ist falsch.')
          process.exit(1)
        }
      }
      const password = await readNewPassword(rl, username)
      if (password.length < 8) {
        console.error('Passwort muss mindestens 8 Zeichen haben.')
        process.exit(1)
      }
      store.setPassword(username, await hashPassword(password))
      console.log(`✓ Passwort für „${username}" geändert.`)
    } finally {
      rl.close()
    }
    return
  }

  if (command === 'remove') {
    if (!username) {
      console.error('Nutzung: npm run user -- remove <name>')
      process.exit(1)
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const answer = await question(rl, `Nutzer „${username}" wirklich löschen (Fahrten bleiben erhalten)? [ja/nein] `)
    rl.close()
    if (answer.trim().toLowerCase() !== 'ja') {
      console.log('Abgebrochen.')
      return
    }
    try {
      store.remove(username)
      console.log(`✓ Nutzer „${username}" entfernt.`)
    } catch (err) {
      console.error(err.message)
      process.exit(1)
    }
    return
  }

  console.error('Befehle: list | add <name> | passwd <name> | remove <name>')
  process.exit(1)
}

main().catch((err) => {
  console.error('Fehler:', err.message)
  process.exit(1)
})
