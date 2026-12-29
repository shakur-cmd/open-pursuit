import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  // Loopback binding alone does not prevent DNS rebinding.
  const host = request.headers.get("host") ?? "";
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host))
    return new NextResponse("Local workspace only", {status:403});
  return NextResponse.next();
}
