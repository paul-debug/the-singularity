import sys,json,re
from urllib.parse import urljoin,urlsplit
from defusedxml import ElementTree as ET
from lxml import html

def clean(text):
    return ' '.join((text or '').split())

def content(node):
    return clean(' '.join(node.itertext())) if node is not None else ''

def tag(n):
    return str(n.tag).split('}')[-1].lower()

def child(node,*tags):
    return next((x for x in node if tag(x) in tags),None)

def read(raw,url):
    try:
        root=ET.fromstring(raw,forbid_dtd=True)
    except Exception:
        root=None
    if root is not None and tag(root) in ('feed','rss','rdf'):
        channel=child(root,'channel')
        title=content(child(channel if channel is not None else root,'title'))
        items=[]
        for entry in root.iter():
            if tag(entry) not in ('entry','item'):
                continue
            name=content(child(entry,'title'))
            link=next((e for e in entry if tag(e)=='link' and e.get('rel','alternate')=='alternate'),None)
            href=(link.get('href') or content(link)) if link is not None else ''
            href=urljoin(url,href) if href else ''
            if urlsplit(href).scheme not in ('http','https') or len(href)>1800:
                href=''
            if not name and not href:
                continue
            date=content(child(entry,'pubdate','published','updated','date'))
            items.append(dict(title=name[:220],link=href,date=date[:50]))
        return dict(kind='feed',title=title[:140],items=items)
    if not re.search(br'<(?:html|head|body|article|p)\b',raw,re.I):
        raise ValueError()
    doc=html.fromstring(raw,parser=html.HTMLParser(no_network=True,encoding='utf-8'))
    for node in doc.xpath('//script|//style|//aside|//nav|//footer|//noscript|//form|//header|//svg'):
        node.drop_tree()
    title=content(doc.find('.//title')) or content(doc.find('.//h1'))
    sections=doc.xpath('//main|//*[@role="main"]|//*[@id="content"]') or doc.xpath('//article') or [doc]
    section=max(sections,key=lambda s:len(content(s)))
    paragraphs=[content(n) for n in section.xpath('.//p|.//h2|.//li[not(.//p)]')]
    body=clean(' '.join(paragraphs)) or content(section)
    if not body:
        raise ValueError()
    return dict(kind='page',title=title[:150],text=body[:3500])

if __name__=='__main__':
    print(json.dumps(read(sys.stdin.buffer.read(),sys.argv[1])))
