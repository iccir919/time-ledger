import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";

// Pages that need you signed in (each also checks on its own)
const SIGNED_IN_PAGES = ["/dashboard", "/budget", "/trends", "/categories", "/calendars", "/inbox", "/settings"];

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refreshes the session if it expired. Don't remove this line.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Signed out on a signed-in page: straight to the home page, before the page (or its loading
  // screen) shows. Signed in on the home page: straight to the dashboard.
  const path = request.nextUrl.pathname;
  const signedInPage = SIGNED_IN_PAGES.some((page) => path === page || path.startsWith(`${page}/`));
  if ((!user && signedInPage) || (user && path === "/")) {
    const url = request.nextUrl.clone();
    url.pathname = user ? "/dashboard" : "/";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    // Keep any refreshed sign-in cookies
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  return response;
}