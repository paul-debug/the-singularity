from io import BytesIO
from zipfile import ZipFile
from base64 import b64encode, b64decode
from docx import Document
from openpyxl import Workbook, load_workbook
from pypdf import PdfReader
from editor import process, Invalid

def edit(name, data, old, new, **extra):
    request=dict(name=name, data=b64encode(data), edits=[dict(find=old,replace=new)], **extra)
    return BytesIO(b64decode(process(request)['data']))

doc=Document()
p=doc.add_paragraph()
p.add_run('Title: ').bold=True
p.add_run('Old name')
b=BytesIO()
doc.save(b)
result=Document(edit('file.docx',b.getvalue(),'Old name','Revised title'))
assert result.paragraphs[0].text=='Title: Revised title'
assert result.paragraphs[0].runs[0].bold

book=Workbook()
book.active['B1']=12
book.active['B2']='=B1*2'
b=BytesIO()
book.save(b)
sheet=load_workbook(edit('sheet.xlsx',b.getvalue(),'=B1*2','=B1*3')).active
assert sheet['B2'].value=='=B1*3' and sheet['B1'].value==12

copy=edit('page.pdf',b'%PDF-test','First','Second',text='First article')
assert 'Second article' in PdfReader(copy).pages[0].extract_text()
b=BytesIO()
with ZipFile(b,'w') as archive:
    archive.writestr('src/feed.py','limit = 12')
    archive.writestr('assets/pixel.bin',b'\x00\xff')
with ZipFile(edit('project.zip',b.getvalue(),'12','42')) as archive:
    assert archive.read('src/feed.py')==b'limit = 42'
    assert archive.read('assets/pixel.bin')==b'\x00\xff'
b=BytesIO()
with ZipFile(b,'w') as archive:
    archive.writestr('../oops.txt','old')
try:
    edit('bad.zip',b.getvalue(),'old','new')
    raise AssertionError()
except Invalid:
    pass
print('Word, Excel, PDF, ZIP and archive path checks passed.')
