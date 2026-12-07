<div align="center">
  <img src="./docs/images/glass-stack.png" alt="Glass Stack" width="256" />
</div>

<h1 align="center">Glass Stack</h1>

<p align="center">
  <em>Server management, made transparent</em>
</p>

---

<div align="center">
  <a href="https://github.com/ipetinate/glass-stack/actions"><img src="https://github.com/ipetinate/glass-stack/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/ipetinate/glass-stack/blob/main/LICENSE"><img src="https://img.shields.io/github/license/ipetinate/glass-stack" alt="License"></a>
  <a href="https://github.com/ipetinate/glass-stack/releases"><img src="https://img.shields.io/github/v/release/ipetinate/glass-stack" alt="Release"></a>
  <a href="https://github.com/ipetinate/glass-stack/stargazers"><img src="https://img.shields.io/github/stars/ipetinate/glass-stack" alt="Stars"></a>
</div>

---

## About

Glass Stack is an open-source server management platform built for homelabs and self-hosted environments. It provides a clean, transparent interface to manage your servers, install and configure applications via Docker containers, browse and edit files, and interact with your system through a built-in terminal — all from a single dashboard.

The goal is to make server administration accessible and intuitive, without sacrificing power or flexibility. Whether you are running a single Raspberry Pi or a multi-node home cluster, Glass Stack gives you visibility and control over your entire infrastructure.

### Features

- **Dashboard** — Real-time overview of your server status, resources, and running services.
- **Applications Store** — Install, update, and remove Docker-based applications with a few clicks.
- **File Manager** — Browse, upload, edit, and manage files directly from the browser.
- **Terminal** — Full shell access to your server without leaving the interface.
- **Settings** — Customize appearance, themes, wallpapers, and system preferences.

## Stack

### Frontend

- **Framework**
  - [React](https://react.dev/)
- **Language**
  - [TypeScript](https://www.typescriptlang.org/)
- **UI Layer**
  - [Tailwind CSS](https://tailwindcss.com/)
  - [Framer Motion](https://www.framer.com/motion/)
  - [Lucide React](https://lucide.dev/)
  - [D3.js](https://d3js.org/)
- **State + Data**
  - [Zustand](https://zustand-demo.pmnd.rs/)
  - [TanStack Query](https://tanstack.com/query)
  - [Axios](https://axios-http.com/)
- **Routing**
  - [React Router](https://reactrouter.com/)
- **Bundler + Tooling**
  - [Vite](https://vite.dev/)
- **Linter + Code Style**
  - [OxLint](https://oxc.rs/docs/guide/usage/linter)
  - [Prettier](https://prettier.io/)
- **Testing**
  - [Vitest](https://vitest.dev/)
  - [Testing Library](https://testing-library.com/)

### Backend

- **Language**
  - [Go](https://go.dev/)
- **HTTP Server**
  - [net/std](https://pkg.go.dev/net/http)
- **Database**
  - [SQLite](https://www.sqlite.org/)
- **Container Management**
  - [Docker Engine API](https://docs.docker.com/engine/api/)
- **Real-time Events**
  - Server-Sent Events (SSE)
- **System Monitoring**
  - Host metrics via Go syscalls

## Useful Links

- [Figma](https://www.figma.com/design/u7JQalT1bK3498NiMmLLvg/GlassStack)
- [GitHub Issues](https://github.com/ipetinate/glass-stack/issues)

## Project Documentation

The product, architecture, roadmap, and delivery backlog live in the
[GlassStack Obsidian vault](./docs/vault/00-start-here/GlassStack.md).
The vault can also be read as regular Markdown without Obsidian.

## Linux beta packages

The GitHub prerelease provides both packages for x86-64. Install the DEB with
`sudo apt install ./glass-stack_*_linux_amd64.deb` or the RPM with
`sudo dnf install ./glass-stack_*_linux_amd64.rpm`. Start it with
`sudo systemctl enable --now glassd` and open `http://127.0.0.1:8070` on the host.
Use an SSH tunnel or a configured HTTPS reverse proxy for remote access.
Run `sudo glassd setup-link` after starting the service and open the returned
link to go directly to account creation. For remote setup, pass
`--url https://your-glassstack-host` using the address configured for the instance.
Share the link only with the person completing setup. Opening it again before
setup completes continues to work. Completing setup invalidates the token.
The setup screen also accepts the bootstrap token manually.
Docker access requires explicit configuration for the service account.

Download the packages and `SHA256SUMS` together, then run
`sha256sum --ignore-missing -c SHA256SUMS` in the download directory.
The Sigstore bundle authenticates the checksum manifest using the release
workflow identity and GitHub Actions OIDC issuer. You can also verify package
provenance with `gh attestation verify PACKAGE -R ipetinate/glass-stack`.
The SPDX SBOM is linked from the same release.
