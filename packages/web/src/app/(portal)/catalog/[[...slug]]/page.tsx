import { CatalogClient, CatalogItem } from "../CatalogClient";

interface PageProps {
  params: Promise<{
    slug?: string[];
  }>;
}

export default async function CatalogPage({ params }: PageProps) {
  const resolvedParams = await params;
  const slug = resolvedParams.slug || [];

  // Extract category and subcategory from path params
  const category = slug[0] ? decodeURIComponent(slug[0]) : null;
  const subcategory = slug[1] ? decodeURIComponent(slug[1]) : null;

  let items: CatalogItem[] = [];
  const backendUrl = process.env.BACKEND_URL || "http://localhost:3001";

  try {
    const res = await fetch(`${backendUrl}/api/catalog`, { cache: "no-store" });
    if (res.ok) {
      items = await res.json();
    } else {
      console.error("Failed to fetch catalog from API, status:", res.status);
    }
  } catch (err) {
    console.error("Error fetching catalog from API:", err);
  }

  return (
    <CatalogClient
      items={items}
      urlCategory={category}
      urlSubcategory={subcategory}
    />
  );
}
