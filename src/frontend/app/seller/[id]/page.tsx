import { redirect } from "next/navigation";
import SellerProfile from "@/components/profile/SellerProfile";
export default async function SellerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (/^\d+$/.test(id)) redirect(`/demo/seller/${id}`);
  return <SellerProfile key={id} id={id} />;
}
