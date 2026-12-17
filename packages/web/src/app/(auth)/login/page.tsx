import { SessionProvider } from "@/components/providers/SessionProvider";
import { ParticleCanvas } from "@/components/auth/ParticleCanvas";
import { LoginCard } from "@/components/auth/LoginCard";
import Image from "next/image";

export default function LoginPage() {
  return (
    <SessionProvider>
      <div
        className="relative h-screen w-full overflow-y-auto overflow-x-hidden"
        style={{ background: "#F8FAFC" }}
      >
        {/* Aurora blobs */}
        <div
          className="absolute animate-blob-slow pointer-events-none"
          style={{
            top: "-10%", left: "-5%",
            width: "70%", height: "70%",
            background: "radial-gradient(circle, rgba(16,207,201,0.3) 0%, transparent 70%)",
            borderRadius: "50%",
            filter: "blur(100px)",
          }}
        />
        <div
          className="absolute animate-blob-mid pointer-events-none"
          style={{
            bottom: "-15%", right: "-10%",
            width: "80%", height: "80%",
            background: "radial-gradient(circle, rgba(22,49,94,0.2) 0%, transparent 70%)",
            borderRadius: "50%",
            filter: "blur(120px)",
          }}
        />
        <div
          className="absolute animate-blob-fast pointer-events-none"
          style={{
            top: "30%", right: "15%",
            width: "50%", height: "50%",
            background: "radial-gradient(circle, rgba(16,207,201,0.15) 0%, transparent 70%)",
            borderRadius: "50%",
            filter: "blur(80px)",
          }}
        />

        {/* Particle canvas */}
        <div className="absolute inset-0 pointer-events-none">
          <ParticleCanvas />
        </div>

        {/* Scrollable Content Container */}
        <div className="min-h-screen w-full flex items-center justify-center p-4 sm:p-8">
          {/* Content */}
          <div className="relative z-10 w-full max-w-6xl mx-auto py-8 flex flex-col lg:flex-row items-center gap-8">

            {/* Left — Brand */}
            <div className="flex-1 flex flex-col gap-8 select-none pointer-events-none">
              {/* Logo block */}
              <div
                className="animate-slide-up delay-100 inline-flex items-center justify-center"
                style={{
                  width: 192, height: 80,
                  background: "#fff",
                  borderRadius: 4,
                  border: "1px solid rgba(22,49,94,0.1)",
                  boxShadow: "0 2px 8px rgba(22,49,94,0.06)",
                }}
              >
                <Image src="/logo-coteccons.png" alt="Coteccons Logo" width={180} height={68} />
              </div>

              {/* Brand name */}
              <div className="animate-slide-up delay-300">
                <div style={{ lineHeight: 1.15 }}>
                  <div
                    className="font-display font-black text-navy"
                    style={{ fontSize: 42, letterSpacing: "-1px" }}
                  >
                    ENTERPRISE
                  </div>
                  <div
                    className="font-display font-black italic ml-16"
                    style={{
                      fontSize: 54,
                      letterSpacing: "-1.5px",
                      background: "linear-gradient(135deg, #10CFC9 0%, #16315E 100%)",
                      WebkitBackgroundClip: "text",
                      WebkitTextFillColor: "transparent",
                      backgroundClip: "text",
                    }}
                  >
                    SERVICE MGT
                  </div>
                </div>
              </div>

              {/* Tagline */}
              <div className="animate-slide-up delay-500 flex flex-col gap-2">
                <p
                  className="font-mono text-turquoise"
                  style={{ fontSize: 14, letterSpacing: "3px", textTransform: "uppercase" }}
                >
                  BUILDING FUTURES
                </p>
                <p
                  className="font-mono"
                  style={{ fontSize: 10, letterSpacing: "1px", color: "rgba(22,49,94,0.7)", textTransform: "uppercase" }}
                >
                  ENTERPRISE SERVICE MANAGEMENT • COTECCONS
                </p>
              </div>
            </div>

            {/* Right — Login card */}
            <div className="animate-slide-up delay-700 w-full max-w-md">
              <LoginCard />
            </div>
          </div>
        </div>
      </div>
    </SessionProvider>
  );
}
