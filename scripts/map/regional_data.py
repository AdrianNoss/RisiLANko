"""Gebietseinteilung der Karten "Deutschland", "Saarland" und "Mainzweiler und Umgebung".

Jedes Gebiet besteht aus Landkreisen (Deutschland) oder Gemeinden
(Saarland). Ein Kreisname passt auch mit vorangestelltem "Landkreis " oder
"Kreis ", so stehen Stadt und Landkreis gleichen Namens (z. B. Kassel) mit
einem Eintrag im selben Gebiet. "region:DE-HH" nimmt ein ganzes Bundesland.

Geheime Missionen: der Name steht vor dem Ziel ("Die Hanse: Halte ...
gleichzeitig."), die Gebiete müssen alle zugleich gehalten werden.
"""

# id: (Name, englischer Name, Bonus)
DE_CONTINENTS = {
    "kueste": ("Norddeutsche Küste", "North German Coast"),
    "niedersachsen": ("Niedersachsen", "Lower Saxony"),
    "nrw": ("Nordrhein-Westfalen", "North Rhine-Westphalia"),
    "suedwesten": ("Südwesten", "The Southwest"),
    "baden-wuerttemberg": ("Baden-Württemberg", "Baden-Württemberg"),
    "bayern": ("Bayern", "Bavaria"),
    "brandenburg": ("Berlin und Brandenburg", "Berlin and Brandenburg"),
    "sachsen": ("Sachsen", "Saxony"),
    "mitteldeutschland": ("Mitteldeutschland", "Central Germany"),
}

# Gebiet: (Kontinent, Name, englischer Name, Kreise)
DE_TERRITORIES = {
    # Norddeutsche Küste
    "schleswig": ("kueste", "Schleswig", "Schleswig", "Nordfriesland; Flensburg; Schleswig-Flensburg; Rendsburg-Eckernförde; Kiel"),
    "holstein": ("kueste", "Holstein", "Holstein", "Dithmarschen; Steinburg; Neumünster; Segeberg; Plön; Ostholstein; Lübeck; Herzogtum Lauenburg"),
    "hamburg": ("kueste", "Hamburg", "Hamburg", "region:DE-HH; Pinneberg; Stormarn"),
    "westmecklenburg": ("kueste", "Westmecklenburg", "West Mecklenburg", "Nordwestmecklenburg; Ludwigslust-Parchim; Schwerin"),
    "rostock": ("kueste", "Rostock", "Rostock", "Rostock"),
    "seenplatte": ("kueste", "Mecklenburgische Seenplatte", "Mecklenburg Lake District", "Mecklenburgische Seenplatte"),
    "vorpommern": ("kueste", "Vorpommern", "Western Pomerania", "Vorpommern-Rügen; Vorpommern-Greifswald"),
    # Niedersachsen und Bremen
    "ostfriesland": ("niedersachsen", "Ostfriesland", "East Frisia", "Emden; Leer; Aurich; Wittmund; Friesland; Wilhelmshaven"),
    "oldenburger-land": ("niedersachsen", "Oldenburger Land", "Oldenburg Land", "Ammerland; Oldenburg; Cloppenburg; Vechta"),
    "emsland": ("niedersachsen", "Emsland und Osnabrück", "Emsland and Osnabrück", "Grafschaft Bentheim; Emsland; Osnabrück"),
    "bremen": ("niedersachsen", "Bremen", "Bremen", "Bremen; Bremerhaven; Delmenhorst; Osterholz; Wesermarsch"),
    "elbe-weser": ("niedersachsen", "Elbe-Weser-Dreieck", "Elbe-Weser Triangle", "Cuxhaven; Stade; Rotenburg (Wümme); Verden"),
    "lueneburger-heide": ("niedersachsen", "Lüneburger Heide", "Lüneburg Heath", "Harburg; Lüneburg; Uelzen; Lüchow-Dannenberg; Heidekreis; Celle"),
    "hannover": ("niedersachsen", "Hannover", "Hanover", "Region Hannover; Schaumburg; Nienburg/Weser; Diepholz; Hameln-Pyrmont"),
    "braunschweig": ("niedersachsen", "Braunschweiger Land", "Brunswick Land", "Braunschweig; Wolfsburg; Salzgitter; Wolfenbüttel; Helmstedt; Peine; Gifhorn"),
    "suedniedersachsen": ("niedersachsen", "Südniedersachsen", "Southern Lower Saxony", "Göttingen; Northeim; Holzminden; Goslar; Hildesheim"),
    # Nordrhein-Westfalen
    "muensterland": ("nrw", "Münsterland", "Münsterland", "Borken; Coesfeld; Steinfurt; Warendorf; Münster"),
    "ostwestfalen": ("nrw", "Ostwestfalen-Lippe", "East Westphalia-Lippe", "Bielefeld; Gütersloh; Lippe; Herford; Höxter; Paderborn; Minden-Lübbecke"),
    "ruhrgebiet": ("nrw", "Ruhrgebiet", "Ruhr", "Duisburg; Oberhausen; Mülheim an der Ruhr; Essen; Bochum; Herne; Gelsenkirchen; Bottrop; Dortmund; Recklinghausen; Unna; Hamm; Hagen; Ennepe-Ruhr-Kreis"),
    "niederrhein": ("nrw", "Niederrhein", "Lower Rhine", "Kleve; Wesel; Viersen; Krefeld; Mönchengladbach; Rhein-Kreis Neuss; Düsseldorf; Mettmann"),
    "koeln-aachen": ("nrw", "Köln und Aachen", "Cologne and Aachen", "Städteregion Aachen; Düren; Euskirchen; Heinsberg; Rhein-Erft-Kreis; Köln; Bonn; Rhein-Sieg-Kreis"),
    "bergisches-land": ("nrw", "Bergisches Land", "Bergisches Land", "Wuppertal; Solingen; Remscheid; Leverkusen; Rheinisch-Bergischer Kreis; Oberbergischer Kreis; Märkischer Kreis"),
    "sauerland": ("nrw", "Sauerland und Siegerland", "Sauerland and Siegerland", "Olpe; Siegen-Wittgenstein; Hochsauerlandkreis; Soest"),
    # Südwesten: Hessen, Rheinland-Pfalz, Saarland
    "nordhessen": ("suedwesten", "Nordhessen", "North Hesse", "Kassel; Werra-Meißner-Kreis; Waldeck-Frankenberg; Schwalm-Eder-Kreis; Hersfeld-Rotenburg"),
    "mittelhessen": ("suedwesten", "Mittelhessen", "Central Hesse", "Marburg-Biedenkopf; Gießen; Lahn-Dill-Kreis; Limburg-Weilburg; Vogelsbergkreis; Fulda"),
    "rhein-main": ("suedwesten", "Rhein-Main", "Rhine-Main", "Frankfurt am Main; Offenbach am Main; Offenbach; Hanau; Main-Kinzig-Kreis; Wetteraukreis; Hochtaunuskreis; Main-Taunus-Kreis; Wiesbaden; Rheingau-Taunus-Kreis; Groß-Gerau; Darmstadt; Darmstadt-Dieburg; Bergstraße; Odenwaldkreis"),
    "eifel-mosel": ("suedwesten", "Eifel und Mosel", "Eifel and Moselle", "Trier; Trier-Saarburg; Bernkastel-Wittlich; Vulkaneifel; Eifelkreis Bitburg-Prüm; Cochem-Zell; Birkenfeld"),
    "mittelrhein": ("suedwesten", "Mittelrhein und Westerwald", "Middle Rhine and Westerwald", "Koblenz; Mayen-Koblenz; Neuwied; Westerwaldkreis; Altenkirchen (Westerwald); Rhein-Lahn-Kreis; Rhein-Hunsrück-Kreis; Ahrweiler"),
    "rheinhessen": ("suedwesten", "Rheinhessen und Nahe", "Rhenish Hesse and Nahe", "Mainz; Mainz-Bingen; Alzey-Worms; Worms; Bad Kreuznach; Donnersbergkreis"),
    "pfalz": ("suedwesten", "Pfalz", "Palatinate", "Kaiserslautern; Kusel; Zweibrücken; Südwestpfalz; Pirmasens; Landau in der Pfalz; Südliche Weinstraße; Germersheim; Bad Dürkheim; Neustadt an der Weinstraße; Speyer; Rhein-Pfalz-Kreis; Ludwigshafen am Rhein; Frankenthal (Pfalz)"),
    "saarland": ("suedwesten", "Saarland", "Saarland", "region:DE-SL"),
    # Baden-Württemberg
    "kurpfalz": ("baden-wuerttemberg", "Kurpfalz", "Electoral Palatinate", "Mannheim; Heidelberg; Rhein-Neckar-Kreis; Neckar-Odenwald-Kreis"),
    "karlsruhe": ("baden-wuerttemberg", "Karlsruhe und Pforzheim", "Karlsruhe and Pforzheim", "Karlsruhe; Rastatt; Baden-Baden; Pforzheim; Enzkreis; Calw"),
    "stuttgart": ("baden-wuerttemberg", "Stuttgart", "Stuttgart", "Stuttgart; Ludwigsburg; Böblingen; Esslingen; Rems-Murr-Kreis; Göppingen"),
    "hohenlohe": ("baden-wuerttemberg", "Hohenlohe und Tauberfranken", "Hohenlohe and Tauber Franconia", "Heilbronn; Hohenlohekreis; Schwäbisch Hall; Main-Tauber-Kreis"),
    "schwarzwald": ("baden-wuerttemberg", "Schwarzwald", "Black Forest", "Ortenaukreis; Freiburg im Breisgau; Emmendingen; Breisgau-Hochschwarzwald; Lörrach; Waldshut; Schwarzwald-Baar-Kreis; Rottweil; Freudenstadt"),
    "schwaebische-alb": ("baden-wuerttemberg", "Schwäbische Alb", "Swabian Jura", "Tübingen; Reutlingen; Zollernalbkreis; Alb-Donau-Kreis; Ulm; Heidenheim; Ostalbkreis"),
    "bodensee": ("baden-wuerttemberg", "Bodensee und Oberschwaben", "Lake Constance and Upper Swabia", "Konstanz; Bodenseekreis; Ravensburg; Sigmaringen; Biberach; Tuttlingen"),
    # Bayern
    "unterfranken": ("bayern", "Unterfranken", "Lower Franconia", "Miltenberg; Würzburg; Kitzingen; Aschaffenburg; Main-Spessart; Bad Kissingen; Rhön-Grabfeld; Schweinfurt; Haßberge"),
    "oberfranken": ("bayern", "Oberfranken", "Upper Franconia", "Bamberg; Forchheim; Bayreuth; Kulmbach; Lichtenfels; Coburg; Kronach; Hof; Wunsiedel im Fichtelgebirge"),
    "mittelfranken": ("bayern", "Mittelfranken", "Middle Franconia", "Ansbach; Weißenburg-Gunzenhausen; Erlangen-Höchstadt; Neustadt an der Aisch-Bad Windsheim; Fürth; Roth; Schwabach; Nürnberg; Erlangen; Nürnberger Land"),
    "oberpfalz": ("bayern", "Oberpfalz", "Upper Palatinate", "Neumarkt in der Oberpfalz; Regensburg; Neustadt an der Waldnaab; Weiden in der Oberpfalz; Amberg-Sulzbach; Amberg; Schwandorf; Cham; Tirschenreuth"),
    "niederbayern": ("bayern", "Niederbayern", "Lower Bavaria", "Kelheim; Landshut; Dingolfing-Landau; Deggendorf; Rottal-Inn; Passau; Straubing; Straubing-Bogen; Regen; Freyung-Grafenau"),
    "muenchen": ("bayern", "München", "Munich", "München; Fürstenfeldbruck; Ebersberg; Erding; Dachau; Freising; Starnberg; Landsberg am Lech; Pfaffenhofen an der Ilm; Ingolstadt; Eichstätt; Neuburg-Schrobenhausen"),
    "oberland": ("bayern", "Oberland und Chiemgau", "Oberland and Chiemgau", "Weilheim-Schongau; Garmisch-Partenkirchen; Bad Tölz-Wolfratshausen; Miesbach; Rosenheim; Berchtesgadener Land; Traunstein; Altötting; Mühldorf am Inn"),
    "schwaben": ("bayern", "Schwaben", "Swabia", "Dillingen an der Donau; Augsburg; Günzburg; Neu-Ulm; Donau-Ries; Aichach-Friedberg"),
    "allgaeu": ("bayern", "Allgäu", "Allgäu", "Lindau; Oberallgäu; Kempten (Allgäu); Kaufbeuren; Ostallgäu; Memmingen; Unterallgäu"),
    # Berlin und Brandenburg
    "berlin": ("brandenburg", "Berlin", "Berlin", "region:DE-BE"),
    "prignitz": ("brandenburg", "Prignitz und Ruppin", "Prignitz and Ruppin", "Prignitz; Ostprignitz-Ruppin; Oberhavel"),
    "uckermark": ("brandenburg", "Uckermark und Barnim", "Uckermark and Barnim", "Uckermark; Barnim"),
    "oderland": ("brandenburg", "Oderland", "Oderland", "Märkisch-Oderland; Oder-Spree; Frankfurt (Oder)"),
    "havelland": ("brandenburg", "Havelland und Fläming", "Havelland and Fläming", "Havelland; Brandenburg an der Havel; Potsdam; Potsdam-Mittelmark; Teltow-Fläming"),
    "lausitz": ("brandenburg", "Lausitz und Spreewald", "Lusatia and Spreewald", "Elbe-Elster; Oberspreewald-Lausitz - Górne Błota-Łužyca; Spree-Neiße - Sprjewja-Nysa; Cottbus - Chóśebuz; Dahme-Spreewald"),
    # Sachsen
    "leipzig": ("sachsen", "Leipziger Land", "Leipzig Land", "Leipzig; Nordsachsen"),
    "dresden": ("sachsen", "Dresden und Elbland", "Dresden and Elbland", "Dresden; Meißen; Sächsische Schweiz-Osterzgebirge"),
    "oberlausitz": ("sachsen", "Oberlausitz", "Upper Lusatia", "Bautzen - Budyšin; Görlitz"),
    "erzgebirge": ("sachsen", "Erzgebirge und Vogtland", "Ore Mountains and Vogtland", "Chemnitz; Erzgebirgskreis; Zwickau; Vogtlandkreis; Mittelsachsen"),
    # Mitteldeutschland: Sachsen-Anhalt und Thüringen
    "altmark": ("mitteldeutschland", "Altmark", "Altmark", "Altmarkkreis Salzwedel; Stendal"),
    "magdeburg": ("mitteldeutschland", "Magdeburger Börde", "Magdeburg Börde", "Magdeburg; Börde; Jerichower Land; Salzlandkreis"),
    "harz": ("mitteldeutschland", "Harz", "Harz", "Harz; Mansfeld-Südharz"),
    "halle": ("mitteldeutschland", "Halle und Anhalt", "Halle and Anhalt", "Halle (Saale); Saalekreis; Burgenlandkreis; Dessau-Roßlau; Anhalt-Bitterfeld; Wittenberg"),
    "thueringer-becken": ("mitteldeutschland", "Thüringer Becken", "Thuringian Basin", "Erfurt; Weimar; Weimarer Land; Sömmerda; Gotha; Unstrut-Hainich-Kreis; Kyffhäuserkreis; Nordhausen; Eichsfeld"),
    "thueringer-wald": ("mitteldeutschland", "Thüringer Wald", "Thuringian Forest", "Wartburgkreis; Schmalkalden-Meiningen; Suhl; Hildburghausen; Sonneberg; Ilm-Kreis; Saalfeld-Rudolstadt"),
    "ostthueringen": ("mitteldeutschland", "Ostthüringen", "East Thuringia", "Jena; Gera; Saale-Holzland-Kreis; Saale-Orla-Kreis; Greiz; Altenburger Land"),
}

# id: (Name, englischer Name, Gebiete)
DE_MISSIONS = {
    "hanse": ("Die Hanse", "The Hanseatic League", "hamburg bremen holstein westmecklenburg rostock vorpommern lueneburger-heide koeln-aachen"),
    "rhein": ("Am Rhein", "Along the Rhine", "schwarzwald karlsruhe kurpfalz pfalz rheinhessen mittelrhein koeln-aachen niederrhein"),
    "elbe": ("Entlang der Elbe", "Along the Elbe", "dresden halle magdeburg altmark prignitz lueneburger-heide hamburg elbe-weser"),
    "donau": ("Entlang der Donau", "Along the Danube", "schwarzwald bodensee schwaebische-alb schwaben muenchen oberpfalz niederbayern"),
    "grossstaedte": ("Die großen Städte", "The big cities", "berlin hamburg muenchen koeln-aachen rhein-main stuttgart leipzig"),
    "mitte": ("Die Mitte Deutschlands", "The heart of Germany", "nordhessen mittelhessen suedniedersachsen harz thueringer-becken thueringer-wald unterfranken"),
    "sueden": ("Der tiefe Süden", "The deep south", "schwarzwald bodensee allgaeu oberland muenchen schwaben"),
    "wein": ("Die Weinbaugebiete", "The wine regions", "pfalz rheinhessen eifel-mosel mittelrhein rhein-main unterfranken halle dresden"),
    "kohle": ("Kohle und Stahl", "Coal and steel", "ruhrgebiet saarland koeln-aachen lausitz halle leipzig erzgebirge"),
}

SL_CONTINENTS = {
    "saarbruecken": ("Regionalverband Saarbrücken", "Greater Saarbrücken"),
    "saarlouis": ("Kreis Saarlouis", "Saarlouis District"),
    "merzig-wadern": ("Kreis Merzig-Wadern", "Merzig-Wadern District"),
    "neunkirchen": ("Kreis Neunkirchen", "Neunkirchen District"),
    "saarpfalz": ("Saarpfalz-Kreis", "Saarpfalz District"),
    "st-wendel": ("Kreis St. Wendel", "St. Wendel District"),
}

# Gebiet: (Kontinent, Name, Gemeinden). Englische Namen = deutsche.
SL_TERRITORIES = {
    "saarbruecken": ("saarbruecken", "Saarbrücken", "Saarbrücken"),
    "voelklingen": ("saarbruecken", "Völklingen", "Völklingen"),
    "puettlingen": ("saarbruecken", "Püttlingen", "Püttlingen"),
    "riegelsberg": ("saarbruecken", "Riegelsberg", "Riegelsberg"),
    "heusweiler": ("saarbruecken", "Heusweiler", "Heusweiler"),
    "quierschied": ("saarbruecken", "Quierschied und Friedrichsthal", "Quierschied; Friedrichsthal"),
    "sulzbach": ("saarbruecken", "Sulzbach", "Sulzbach/Saar"),
    "kleinblittersdorf": ("saarbruecken", "Kleinblittersdorf", "Kleinblittersdorf"),
    "grossrosseln": ("saarbruecken", "Großrosseln", "Großrosseln"),
    "saarlouis": ("saarlouis", "Saarlouis", "Saarlouis"),
    "dillingen": ("saarlouis", "Dillingen", "Dillingen/Saar"),
    "ensdorf-bous": ("saarlouis", "Ensdorf und Bous", "Ensdorf/Saar; Bous"),
    "wadgassen": ("saarlouis", "Wadgassen", "Wadgassen"),
    "ueberherrn": ("saarlouis", "Überherrn", "Überherrn"),
    "wallerfangen": ("saarlouis", "Wallerfangen", "Wallerfangen"),
    "rehlingen-siersburg": ("saarlouis", "Rehlingen-Siersburg", "Rehlingen-Siersburg"),
    "saarwellingen": ("saarlouis", "Saarwellingen", "Saarwellingen"),
    "nalbach": ("saarlouis", "Nalbach", "Nalbach"),
    "schwalbach": ("saarlouis", "Schwalbach", "Schwalbach"),
    "lebach": ("saarlouis", "Lebach", "Lebach"),
    "schmelz": ("saarlouis", "Schmelz", "Schmelz"),
    "merzig": ("merzig-wadern", "Merzig", "Merzig"),
    "mettlach": ("merzig-wadern", "Mettlach", "Mettlach"),
    "perl": ("merzig-wadern", "Perl", "Perl"),
    "beckingen": ("merzig-wadern", "Beckingen", "Beckingen"),
    "losheim": ("merzig-wadern", "Losheim am See", "Losheim am See"),
    "wadern": ("merzig-wadern", "Wadern", "Wadern"),
    "weiskirchen": ("merzig-wadern", "Weiskirchen", "Weiskirchen"),
    "neunkirchen": ("neunkirchen", "Neunkirchen", "Neunkirchen"),
    "spiesen-elversberg": ("neunkirchen", "Spiesen-Elversberg", "Spiesen-Elversberg"),
    "schiffweiler": ("neunkirchen", "Schiffweiler", "Schiffweiler"),
    "ottweiler": ("neunkirchen", "Ottweiler", "Ottweiler"),
    "illingen": ("neunkirchen", "Illingen", "Illingen"),
    "merchweiler": ("neunkirchen", "Merchweiler", "Merchweiler"),
    "eppelborn": ("neunkirchen", "Eppelborn", "Eppelborn"),
    "homburg": ("saarpfalz", "Homburg", "Homburg"),
    "bexbach": ("saarpfalz", "Bexbach", "Bexbach"),
    "kirkel": ("saarpfalz", "Kirkel", "Kirkel"),
    "st-ingbert": ("saarpfalz", "St. Ingbert", "Sankt Ingbert"),
    "blieskastel": ("saarpfalz", "Blieskastel", "Blieskastel"),
    "mandelbachtal": ("saarpfalz", "Mandelbachtal", "Mandelbachtal"),
    "gersheim": ("saarpfalz", "Gersheim", "Gersheim"),
    "st-wendel": ("st-wendel", "St. Wendel", "Sankt Wendel"),
    "tholey": ("st-wendel", "Tholey", "Tholey"),
    "marpingen": ("st-wendel", "Marpingen", "Marpingen"),
    "oberthal": ("st-wendel", "Oberthal", "Oberthal"),
    "namborn": ("st-wendel", "Namborn", "Namborn"),
    "freisen": ("st-wendel", "Freisen", "Freisen"),
    "nohfelden": ("st-wendel", "Nohfelden", "Nohfelden"),
    "nonnweiler": ("st-wendel", "Nonnweiler", "Nonnweiler"),
}

SL_MISSIONS = {
    "saar": ("Entlang der Saar", "Along the Saar", "saarbruecken voelklingen ensdorf-bous saarlouis dillingen beckingen merzig mettlach"),
    "blies": ("Entlang der Blies", "Along the Blies", "st-wendel ottweiler neunkirchen kirkel homburg blieskastel gersheim"),
    "kohle": ("Kohle und Stahl", "Coal and steel", "voelklingen neunkirchen dillingen puettlingen quierschied sulzbach ensdorf-bous schiffweiler"),
    "hochwald": ("Hochwald und Bostalsee", "Hochwald and Lake Bostal", "nonnweiler nohfelden wadern weiskirchen losheim freisen tholey"),
    "grenze": ("An der Grenze zu Frankreich", "Along the French border", "perl wallerfangen rehlingen-siersburg ueberherrn grossrosseln saarbruecken kleinblittersdorf gersheim"),
    "kreisstaedte": ("Die Kreisstädte", "The district towns", "saarbruecken saarlouis merzig neunkirchen homburg st-wendel"),
    "bliesgau": ("Biosphäre Bliesgau", "Bliesgau biosphere", "kleinblittersdorf mandelbachtal gersheim blieskastel kirkel st-ingbert"),
    "herz": ("Das Herz des Saarlandes", "The heart of the Saarland", "lebach eppelborn illingen marpingen tholey schmelz heusweiler"),
    "saargau": ("Der Saargau", "The Saargau", "perl mettlach merzig wallerfangen rehlingen-siersburg ueberherrn"),
}

# --- Mainzweiler und Umgebung --------------------------------------------------
# Gebiete aus Ortsteilen (Overture "locality"). "Name@lon,lat" wählt bei
# doppelten Namen den Ortsteil an dieser Stelle. "rest:Gemeinde" ist die ganze
# Gemeinde abzüglich aller anderen Gebiete der Karte und der mit "-Name"
# ausgenommenen Ortsteile (die bleiben Umland).

MZ_CONTINENTS = {
    "ottweiler": ("Ottweiler", "Ottweiler"),
    "illtal": ("Illtal", "Ill Valley"),
    "grubenland": ("Grubenland", "Mining Country"),
    "marpingen": ("Marpingen", "Marpingen"),
    "st-wendel": ("St. Wendeler Land", "St. Wendel Country"),
    "neunkirchen": ("Neunkirchen", "Neunkirchen"),
    "eppelborn": ("Eppelborn", "Eppelborn"),
}

# Gebiet: (Kontinent, Name, Ortsteile). Englische Namen = deutsche.
MZ_TERRITORIES = {
    "mainzweiler": ("ottweiler", "Mainzweiler", "Mainzweiler"),
    "ottweiler": ("ottweiler", "Ottweiler", "rest:Ottweiler"),
    "steinbach": ("ottweiler", "Steinbach", "Steinbach@7.21,49.41"),
    "fuerth": ("ottweiler", "Fürth", "Fürth"),
    "lautenbach": ("ottweiler", "Lautenbach", "Lautenbach"),
    "illingen": ("illtal", "Illingen", "rest:Illingen"),
    "hirzweiler": ("illtal", "Hirzweiler", "Hirzweiler"),
    "welschbach": ("illtal", "Welschbach", "Welschbach"),
    "wustweiler": ("illtal", "Wustweiler", "Wustweiler"),
    "huettigweiler": ("illtal", "Hüttigweiler", "Hüttigweiler"),
    "uchtelfangen": ("illtal", "Uchtelfangen", "Uchtelfangen"),
    "schiffweiler": ("grubenland", "Schiffweiler", "rest:Schiffweiler"),
    "stennweiler": ("grubenland", "Stennweiler", "Stennweiler"),
    "heiligenwald": ("grubenland", "Heiligenwald", "Heiligenwald"),
    "landsweiler-reden": ("grubenland", "Landsweiler-Reden", "Landsweiler-Reden"),
    "merchweiler": ("grubenland", "Merchweiler", "rest:Merchweiler"),
    "wemmetsweiler": ("grubenland", "Wemmetsweiler", "Wemmetsweiler"),
    "marpingen": ("marpingen", "Marpingen", "rest:Marpingen"),
    "urexweiler": ("marpingen", "Urexweiler", "Urexweiler"),
    "alsweiler": ("marpingen", "Alsweiler", "Alsweiler"),
    "berschweiler": ("marpingen", "Berschweiler", "Berschweiler@7.02,49.44"),
    "st-wendel": ("st-wendel", "St. Wendel", "rest:Sankt Wendel; -Baltersweiler; -Hoof; -Leitersweiler; -Marth; -Niederkirchen; -Osterbrücken; -Saal; -Bubach@7.276,49.461"),
    "niederlinxweiler": ("st-wendel", "Niederlinxweiler", "Niederlinxweiler"),
    "oberlinxweiler": ("st-wendel", "Oberlinxweiler", "Oberlinxweiler"),
    "remmesweiler": ("st-wendel", "Remmesweiler", "Remmesweiler"),
    "winterbach": ("st-wendel", "Winterbach", "Winterbach"),
    "werschweiler": ("st-wendel", "Werschweiler", "Werschweiler"),
    "doerrenbach": ("st-wendel", "Dörrenbach", "Dörrenbach"),
    "urweiler": ("st-wendel", "Urweiler", "Urweiler"),
    "bliesen": ("st-wendel", "Bliesen", "Bliesen"),
    "neunkirchen": ("neunkirchen", "Neunkirchen", "Neunkirchen@7.188,49.321"),
    "wiebelskirchen": ("neunkirchen", "Wiebelskirchen", "Wiebelskirchen"),
    "hangard": ("neunkirchen", "Hangard", "Hangard"),
    "muenchwies": ("neunkirchen", "Münchwies", "Münchwies"),
    "eppelborn": ("eppelborn", "Eppelborn", "rest:Eppelborn; -Habach; -Bubach-Calmesweiler"),
    "dirmingen": ("eppelborn", "Dirmingen", "Dirmingen"),
    "humes": ("eppelborn", "Humes", "Humes; Hierscheid"),
    "wiesbach": ("eppelborn", "Wiesbach", "Wiesbach@6.977,49.371"),
}

MZ_MISSIONS = {
    "heimat": ("Rund um Mainzweiler", "Around Mainzweiler", "mainzweiler urexweiler hirzweiler welschbach remmesweiler niederlinxweiler ottweiler"),
    "blies": ("Entlang der Blies", "Along the Blies", "bliesen st-wendel oberlinxweiler niederlinxweiler ottweiler wiebelskirchen neunkirchen"),
    "ill": ("Entlang der Ill", "Along the Ill", "urexweiler dirmingen eppelborn wustweiler hirzweiler illingen wemmetsweiler"),
    "ostertal": ("Das Ostertal", "The Oster Valley", "werschweiler doerrenbach fuerth steinbach hangard wiebelskirchen"),
    "kohle": ("Kohle und Eisen", "Coal and iron", "landsweiler-reden heiligenwald schiffweiler stennweiler merchweiler neunkirchen"),
    "rathaeuser": ("Die Rathäuser", "The town halls", "ottweiler illingen schiffweiler merchweiler marpingen st-wendel eppelborn neunkirchen"),
    "norden": ("Die Nordflanke", "The northern flank", "bliesen alsweiler winterbach urweiler marpingen st-wendel"),
    "westen": ("Die Westflanke", "The western flank", "eppelborn wiesbach humes dirmingen berschweiler uchtelfangen"),
    "osten": ("Die Ostflanke", "The eastern flank", "lautenbach muenchwies hangard doerrenbach werschweiler urweiler fuerth"),
}
