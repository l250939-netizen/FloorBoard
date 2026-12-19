export function syntheticPdf(){
  const objects=['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  for(const text of ['A kernel contains the vectors mapped to zero.','A projection finds the closest point on a subspace.','']){
    const stream=`BT /F1 12 Tf 72 700 Td (${text}) Tj ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length+2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  }
  let body='%PDF-1.4\n',xref='0000000000 65535 f \n'
  objects.forEach((obj,i)=>{
    xref+=String(body.length).padStart(10,'0')+' 00000 n \n'
    body+=`${i+1} 0 obj\n${obj}\nendobj\n`
  })
  return body+`xref\n0 10\n${xref}trailer\n<< /Size 10 /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF\n`
}
