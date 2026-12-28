"""Process one bounded in-memory copy. Filenames are never used as disk paths."""
import ast, base64, csv, io, json, re, sys, zipfile
from pathlib import PurePosixPath

class Invalid(Exception):
    pass

def require(ok, message):
    if not ok:
        raise Invalid(message)

def archive(raw):
    z = zipfile.ZipFile(io.BytesIO(raw))
    items = z.infolist()
    require(len(items) <= 500 and sum(i.file_size for i in items) <= 12*1024*1024,
            'Archive exceeds 500 entries or 12 MB expanded.')
    require(len(set(z.namelist())) == len(items), 'Duplicate archive names.')
    for i in items:
        require(not (i.flag_bits & 1 or i.filename.startswith('/') or ':' in i.filename
                     or '\\' in i.filename or '..' in PurePosixPath(i.filename).parts
                     or i.external_attr >> 28 == 10), 'Unsupported archive path, link or encryption.')
    return z

def validate(name, text):
    suffix = PurePosixPath(name.lower()).suffix
    try:
        if suffix == '.py':
            ast.parse(text)
        elif suffix == '.json':
            json.loads(text)
        elif suffix == '.xml':
            from defusedxml.ElementTree import fromstring
            fromstring(text)
        elif suffix == '.csv':
            for row in csv.reader(io.StringIO(text), strict=True):
                pass
        else:
            return 'Text replacement checked'
    except Exception:
        raise Invalid('The edited copy failed the '+suffix+' syntax check. Review your change.')
    return suffix+' syntax checked'

def pdf_copy(text):
    from reportlab.pdfgen.canvas import Canvas
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.lib.utils import simpleSplit
    from pypdf import PdfReader
    output = io.BytesIO()
    pdfmetrics.registerFont(TTFont('Body','Vera.ttf'))
    c = Canvas(output, pagesize=(595,842))
    c.setFont('Body',11)
    y = 790
    for line in text.splitlines():
        for part in simpleSplit(line,'Body',11,505) or ['']:
            while part or part == '':
                if y < 50:
                    c.showPage()
                    c.setFont('Body',11)
                    y = 790
                n = len(part)
                if c.stringWidth(part,'Body',11)>505:
                    n = min(90,n)
                    while n>1 and c.stringWidth(part[:n],'Body',11)>505:
                        n -= 1
                c.drawString(45,y,part[:n])
                y -= 15
                if n == len(part):
                    break
                part = part[n:]
    c.save()
    output.seek(0)
    require(len(PdfReader(output).pages)>0,'No PDF pages generated.')
    return output.getvalue()

def process(request):
    raw = base64.b64decode(request['data'],validate=True)
    name = request['name']
    kind = name.lower().split('.')[-1]
    entries, objects = {}, {}
    if kind in ('docx','xlsx','zip'):
        z = archive(raw)
    if kind == 'docx':
        from docx import Document
        doc = Document(io.BytesIO(raw))
        paragraphs = list(doc.paragraphs)
        for table in doc.tables:
            for row in table.rows:
                for cell in row.cells:
                    paragraphs.extend(cell.paragraphs)
        seen = set()
        for i,p in enumerate(paragraphs):
            if p.text and p._p not in seen and p.text == ''.join(r.text for r in p.runs):
                seen.add(p._p)
                entries['p'+str(i+1)] = p.text
                objects['p'+str(i+1)] = p
    elif kind == 'xlsx':
        from openpyxl import load_workbook
        book = load_workbook(io.BytesIO(raw),keep_links=False)
        for sheet in book:
            require(sheet.max_row*sheet.max_column<=200000,'Worksheet is too large for editing.')
            for row in sheet:
                for cell in row:
                    if cell.value is not None:
                        key = sheet.title+'!'+cell.coordinate
                        entries[key] = str(cell.value)
                        objects[key] = cell
    elif kind == 'zip':
        for item in z.infolist():
            if not re.search(r'\.(txt|md|py|js|jsx|ts|tsx|html|css|sql|csv|xml|json|ya?ml|java|c|cpp|go|rs|rb|php|sh)$',item.filename,re.I):
                continue
            try:
                text = z.read(item).decode('utf-8-sig')
                if '\0' not in text:
                    entries[item.filename] = text
            except UnicodeDecodeError:
                continue
    elif kind == 'pdf':
        entries['text'] = request['text']
        require(entries['text'].strip(),'This PDF has no selectable text. Provide a text version.')
    else:
        entries['text'] = raw.decode('utf-8-sig')
    require(entries,'No editable text found.')
    edits = request.get('edits')
    if edits is None:
        parts, remaining = [], 48000
        for key,value in entries.items():
            if remaining <= 0:
                break
            parts.append([key,value[:remaining]])
            remaining -= len(key)+len(value)+8
        return {'parts':parts}
    require(1<=len(edits)<=20,'Use 1 to 20 replacements.')
    changed, checks = {}, set()
    for edit in edits:
        key, old, new = edit.get('target',''),edit['find'],edit['replace']
        require(isinstance(old,str) and old and isinstance(new,str) and old!=new and '\0' not in new,
                'Choose nonempty search text and a different replacement.')
        if not key:
            matches=[k for k,v in entries.items() if old in v]
            require(len(matches)==1,'Use a unique search or specify a paragraph, cell or archive path.')
            key=matches[0]
        require(key in entries,'Unknown target. Review the file preview.')
        value=changed.get(key,entries[key])
        if '\r\n' in value:
            old,new=[s.replace('\r\n','\n').replace('\n','\r\n') for s in (old,new)]
        require(value.count(old)==1,'Search text must occur exactly once. Include more surrounding text.')
        changed[key]=value.replace(old,new,1)
        edit['target']=key
    output=io.BytesIO()
    if kind=='docx':
        for key,new in changed.items():
            p=objects[key]
            require(not p._p.xpath('.//w:drawing|.//w:fldChar|.//w:object'),'Choose a paragraph without embedded objects.')
            old=entries[key]
            start=0
            while start<min(len(old),len(new)) and old[start]==new[start]:
                start+=1
            tail=0
            while tail<min(len(old),len(new))-start and old[-1-tail]==new[-1-tail]:
                tail+=1
            pos=0
            for run in p.runs:
                end=pos+len(run.text)
                if end>=start and pos<len(old)-tail:
                    prefix=run.text[:max(0,start-pos)]
                    suffix=run.text[max(0,len(old)-tail-pos):]
                    run.text=prefix+(new[start:len(new)-tail] if pos<=start<end else '')+suffix
                pos=end
            if start==len(old):
                p.add_run(new[start:])
            if p.text!=new:
                p.text=new
        doc.save(output)
        output.seek(0)
        Document(output)
        checks.add('Word copy reopened')
    elif kind=='xlsx':
        for key,new in changed.items():
            cell=objects[key]
            require(len(new)<=32767,'Cell exceeds the Excel text limit.')
            if isinstance(cell.value,(float,int)) and re.fullmatch(r'-?\d+(\.\d+)?',new):
                cell.value=float(new) if '.' in new else int(new)
            else:
                cell.value=new
        book.save(output)
        output.seek(0)
        load_workbook(output,read_only=True).close()
        checks.add('Workbook reopened. Formulas have not been calculated')
    elif kind=='pdf':
        output.write(pdf_copy(changed['text']))
        checks.add('Text-only PDF rebuilt and reopened')
    elif kind=='zip':
        with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED) as dest:
            for item in z.infolist():
                data=z.read(item)
                if item.filename in changed:
                    new=changed[item.filename]
                    checks.add(validate(item.filename,new))
                    data=new.encode('utf-8-sig' if data.startswith(b'\xef\xbb\xbf') else 'utf-8')
                dest.writestr(item,data)
        require(archive(output.getvalue()).testzip() is None,'Archive could not be verified.')
        checks.add('ZIP integrity checked')
    else:
        checks.add(validate(name,changed['text']))
        output.write(changed['text'].encode('utf-8-sig' if raw.startswith(b'\xef\xbb\xbf') else 'utf-8'))
    data=output.getvalue()
    require(0<len(data)<=2097152 and data!=raw,'Edited copy is empty, unchanged or exceeds 2 MB.')
    return {'data':base64.b64encode(data).decode(),'edits':edits,'checks':sorted(checks),
            'text':changed.get('text','')[:48000] if kind=='pdf' else ''}

if __name__=='__main__':
    try:
        result=process(json.load(sys.stdin.buffer))
    except Invalid as e:
        result={'error':str(e)}
    except Exception:
        result={'error':'Unable to process this file. Check its format, encryption and contents.'}
    print(json.dumps(result,ensure_ascii=True))
