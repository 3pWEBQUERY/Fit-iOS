/**
 * Minimaler S3-kompatibler Server für lokale Entwicklung und Tests.
 * Unterstützt genau die Operationen, die src/lib/storage.ts verwendet
 * (Path-Style): PUT/GET/HEAD/DELETE Object, HEAD Bucket, PUT Bucket CORS.
 * Signaturen werden nicht geprüft. Nicht für die Produktion gedacht; dort
 * läuft der Railway Bucket.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";

type StoredObject = { body: Buffer; contentType: string };

export type S3Emulator = {
  url: string;
  objects: Map<string, StoredObject>;
  close: () => Promise<void>;
};

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

function xmlError(response: ServerResponse, status: number, code: string) {
  response.writeHead(status, { "Content-Type": "application/xml" });
  response.end(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code></Error>`);
}

export function startS3Emulator(port = 9100, host = "127.0.0.1"): Promise<S3Emulator> {
  const objects = new Map<string, StoredObject>();

  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", `http://${host}:${port}`);
    const origin = request.headers.origin;
    if (origin) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Access-Control-Allow-Methods", "PUT, GET, HEAD");
      response.setHeader("Access-Control-Allow-Headers", "*");
      response.setHeader("Access-Control-Expose-Headers", "ETag");
    }
    if (request.method === "OPTIONS") {
      response.writeHead(204).end();
      return;
    }

    const [, bucket, ...rest] = url.pathname.split("/");
    const key = decodeURIComponent(rest.join("/"));
    if (!bucket) {
      xmlError(response, 400, "InvalidBucketName");
      return;
    }
    const objectId = `${bucket}/${key}`;

    try {
      if (!key) {
        // Bucket-Operationen
        if (request.method === "HEAD" || request.method === "GET") {
          response.writeHead(200).end();
          return;
        }
        if (request.method === "PUT" && url.searchParams.has("cors")) {
          await readBody(request);
          response.writeHead(200).end();
          return;
        }
        xmlError(response, 405, "MethodNotAllowed");
        return;
      }

      if (request.method === "PUT") {
        const body = await readBody(request);
        objects.set(objectId, {
          body,
          contentType: request.headers["content-type"] ?? "application/octet-stream",
        });
        response.writeHead(200, { ETag: `"${body.length}"` }).end();
        return;
      }

      const stored = objects.get(objectId);

      if (request.method === "DELETE") {
        objects.delete(objectId);
        response.writeHead(204).end();
        return;
      }

      if (!stored) {
        if (request.method === "HEAD") {
          response.writeHead(404).end();
        } else {
          xmlError(response, 404, "NoSuchKey");
        }
        return;
      }

      const contentType = url.searchParams.get("response-content-type") ?? stored.contentType;

      if (request.method === "HEAD") {
        response
          .writeHead(200, {
            "Content-Type": contentType,
            "Content-Length": stored.body.length,
          })
          .end();
        return;
      }

      if (request.method === "GET") {
        const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
        if (range) {
          const start = Number(range[1]);
          const end = Math.min(
            range[2] ? Number(range[2]) : stored.body.length - 1,
            stored.body.length - 1,
          );
          const slice = stored.body.subarray(start, end + 1);
          response.writeHead(206, {
            "Content-Type": contentType,
            "Content-Length": slice.length,
            "Content-Range": `bytes ${start}-${end}/${stored.body.length}`,
          });
          response.end(slice);
          return;
        }
        response.writeHead(200, {
          "Content-Type": contentType,
          "Content-Length": stored.body.length,
        });
        response.end(stored.body);
        return;
      }

      xmlError(response, 405, "MethodNotAllowed");
    } catch (error) {
      console.error("S3-Emulator:", error);
      xmlError(response, 500, "InternalError");
    }
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      resolve({
        url: `http://${host}:${port}`,
        objects,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}

// Direkter Aufruf: `pnpm --filter web dev:s3`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.S3_EMULATOR_PORT ?? 9100);
  startS3Emulator(port).then((emulator) => {
    console.log(`S3-Emulator läuft auf ${emulator.url}`);
  });
}
