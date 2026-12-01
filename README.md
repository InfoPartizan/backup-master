# Backup Master

Backup Master copies servers, site files and databases onto a disk you control. Nothing is uploaded to a third-party cloud. The first run copies everything. Later runs send only what changed.

![Backup jobs](docs/screenshots/01-jobs.png)

This repository is the community edition. It has no account, no license server and no device binding. Signed installers, updates and support are on the website:

<a href="https://backup-master.ru/" target="_blank" rel="noopener noreferrer"><strong>https://backup-master.ru</strong></a>

## What it copies

- Files over SFTP, FTP, FTPS and WebDAV
- Folders and disks on this computer, including an external drive
- MySQL, MariaDB and PostgreSQL dumps over SSH. The dump is created on the server and compressed there, so the database does not need to be open to the internet
- A schedule: every few minutes, daily, on selected weekdays, or when the app starts
- Earlier versions of changed and deleted files, kept for a period you choose

## Install from source

Node.js 22 or newer.

```bash
npm install
npm run dev
```

`npm install` downloads the rclone binary for the current platform into `vendor/rclone/`. That folder is not part of the git history.

Open the app and create a backup. Passwords you type are encrypted with a key that stays on this computer.

## Screenshots

Jobs, a database copy, dump files, run history and statistics. The servers in these pictures are the documentation addresses `203.0.113.0/24`. They are not real hosts.

| Jobs | Database over SSH |
| --- | --- |
| ![Jobs](docs/screenshots/01-jobs.png) | ![Database](docs/screenshots/02-database.png) |

| Dump files | History |
| --- | --- |
| ![Dumps](docs/screenshots/03-dumps.png) | ![History](docs/screenshots/04-history.png) |

| Statistics | Connections |
| --- | --- |
| ![Statistics](docs/screenshots/05-statistics.png) | ![Connections](docs/screenshots/07-connections.png) |

## Official builds

Ready installers for macOS, Windows and Linux:

<a href="https://backup-master.ru/download/" target="_blank" rel="noopener noreferrer">https://backup-master.ru/download/</a>

## Engine

File transfer is done by <a href="https://rclone.org" target="_blank" rel="noopener noreferrer">rclone</a>, written by <a href="https://www.craig-wood.com/nick/" target="_blank" rel="noopener noreferrer">Nick Craig-Wood</a> and published under the MIT license. Backup Master does not modify rclone. It downloads an official build and runs it. The license text is in <a href="NOTICE" target="_blank" rel="noopener noreferrer">NOTICE</a>.

## License

The community edition in this repository is MIT. See <a href="LICENSE" target="_blank" rel="noopener noreferrer">LICENSE</a>.
