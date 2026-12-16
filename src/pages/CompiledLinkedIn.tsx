import { useEffect, useRef } from "react";
import Seo from "@/components/site/Seo";
import { ROUTE_SEO } from "@/seo/routes";
import { reportLinkedInSignIn } from "@/lib/linkedin";

/** The small window LinkedIn returns to. It hands the sign-in to the recap page and closes. */
const CompiledLinkedIn = () => {
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    reportLinkedInSignIn();
    window.close();
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 text-center font-sans">
      <Seo {...ROUTE_SEO["/compiled/linkedin"]} />
      <div>
        <h1 className="display-serif text-4xl">Back to your recap</h1>
        <p className="mt-4 text-muted-foreground">You can close this window.</p>
      </div>
    </div>
  );
};

export default CompiledLinkedIn;
