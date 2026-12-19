import { expect, it } from "@effect/vitest";
import { HttpServerRequest } from "effect/http";
import * as Option from "effect/Option";

import { requestUrl } from "./requestUrl.ts";

it("treats a forwarded wss proto as https", () => {
  const request = HttpServerRequest.fromWeb(
    new Request("http://t3.example.com/ws", {
      headers: { host: "t3.example.com", "x-forwarded-proto": "wss" },
    }),
  );
  const url = requestUrl(request);
  expect(Option.isSome(url) && url.value.protocol).toBe("https:");
});
