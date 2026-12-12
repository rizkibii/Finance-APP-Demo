// Startup file untuk cPanel "Setup Node.js App" (Passenger) — proses Node.js biasa, bukan serverless.
// Sebelum menjalankan: `npm run build` harus sudah dijalankan.
import http from "node:http";
import next from "next";

const port = parseInt(process.env.PORT || "3000", 10);
const hostname = process.env.HOSTNAME_BIND || "0.0.0.0";

const app = next({ dev: false, hostname, port });
const handle = app.getRequestHandler();

app
  .prepare()
  .then(() => {
    http
      .createServer((req, res) => handle(req, res))
      .listen(port, hostname, () => {
        console.log(`> Finance Reporting ready on http://${hostname}:${port}`);
      });
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
