import Image from "next/image";

export function BrandMark({ size, reverse = false }: { size: number; reverse?: boolean }) {
  return <Image src={reverse ? "/brand/musikschule-mark-reverse.svg" : "/brand/musikschule-mark.svg"} alt="" width={size} height={size} priority aria-hidden="true" />;
}
