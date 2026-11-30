from io import BytesIO

from docx import Document
from pptx import Presentation
from pptx.util import Inches
from reportlab.pdfgen import canvas

from app import documents


def test_pdf_keeps_page_references_and_marks_blank_pages(tmp_path, monkeypatch):
    monkeypatch.setattr(documents.shutil, "which", lambda _: None)
    path = tmp_path / "duas-paginas.pdf"
    pdf = canvas.Canvas(str(path))
    pdf.drawString(72, 720, "Primeira pagina")
    pdf.showPage()
    pdf.showPage()
    pdf.save()
    sections = documents.extract(path, ".pdf")
    assert len(sections) == 2
    assert sections[0][:2] == ("Página 1", 1) and "Primeira pagina" in sections[0][2]
    assert sections[1] == ("Página 2", 2, "")


def test_docx_and_pptx_preserve_section_names(tmp_path):
    docx_path = tmp_path / "texto.docx"
    doc = Document()
    doc.add_heading("Estrutura de dados")
    doc.add_paragraph("Uma pilha segue a ordem LIFO.")
    doc.save(docx_path)
    assert documents.extract(docx_path, ".docx")[1] == ("Parágrafo 2", None, "Uma pilha segue a ordem LIFO.")

    slides = Presentation()
    slide = slides.slides.add_slide(slides.slide_layouts[6])
    box = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(5), Inches(1))
    box.text_frame.text = "Algoritmos de busca"
    content = BytesIO()
    slides.save(content)
    path = tmp_path / "aula.pptx"
    path.write_bytes(content.getvalue())
    assert documents.extract(path, ".pptx") == [("Slide 1", 1, "Algoritmos de busca")]
