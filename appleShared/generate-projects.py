#!/usr/bin/env python3
"""Regenerate the checked-in native Xcode projects and assets."""
from pathlib import Path
import hashlib,json,plistlib
from PIL import Image
R=Path(__file__).resolve().parents[1]
Q=lambda s:json.dumps(str(s),ensure_ascii=False)
for ios in [True,False]:
    folder=R/('iosApp' if ios else 'macOSApp'); name='YouMuIOS' if ios else 'YouMuMacOS'; proj=folder/'YouMu.xcodeproj';proj.mkdir(exist_ok=True)
    objects={}
    def ID(key):return hashlib.sha1((name+key).encode()).hexdigest()[:24].upper()
    def add(key,isa,**props):
        i=ID(key);objects[i]={'isa':isa,**props};return i
    def arr(values):return '('+', '.join(values)+',)' if values else '()'
    def ref(path,typ):return add('ref'+path,'PBXFileReference',lastKnownFileType=typ,path=Q(path),sourceTree='"<group>"')
    def build(ref):return add('build'+ref,'PBXBuildFile',fileRef=ref)
    src=[str(p.relative_to(folder)) for p in sorted((folder/'Sources').glob('*.swift'))]+['../appleShared/Sources/'+p.name for p in sorted((R/'appleShared/Sources').glob('*.swift'))]
    srefs=[ref(p,'sourcecode.swift') for p in src]; refs=[ref('Assets.xcassets','folder.assetcatalog')]; inf=ref('Info.plist','text.plist.xml')
    if ios:refs.append(ref('../shared/src/main/resources/umovie/host_shim.js','sourcecode.javascript'))
    product=add('product','PBXFileReference',explicitFileType='wrapper.application',includeInIndex='0',path=Q(name+'.app'),sourceTree='BUILT_PRODUCTS_DIR')
    products=add('products','PBXGroup',children=arr([product]),name='Products',sourceTree='"<group>"')
    group=add('group','PBXGroup',children=arr(srefs+refs+[inf,products]),sourceTree='"<group>"')
    package=[]; pkgprod=[]; frameworks=[]
    if ios:
        package=[add('zip','XCRemoteSwiftPackageReference',repositoryURL=Q('https://github.com/weichsel/ZIPFoundation.git'),requirement='{kind = exactVersion; version = 0.9.19;}')]
        pkgprod=[add('zipprod','XCSwiftPackageProductDependency',package=package[0],productName='ZIPFoundation')]
        frameworks=[add('zipbuild','PBXBuildFile',productRef=pkgprod[0])]
    phases=[add('sources','PBXSourcesBuildPhase',buildActionMask='2147483647',files=arr([build(r) for r in srefs]),runOnlyForDeploymentPostprocessing='0'),add('frameworks','PBXFrameworksBuildPhase',buildActionMask='2147483647',files=arr(frameworks),runOnlyForDeploymentPostprocessing='0'),add('resources','PBXResourcesBuildPhase',buildActionMask='2147483647',files=arr([build(r) for r in refs]),runOnlyForDeploymentPostprocessing='0')]
    script='set -eu\npython3 "$SRCROOT/../appleShared/prepare-ui.py" "$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/WebUI"\n'
    if not ios:script+='test -x "$SRCROOT/BackendBundle/runtime/bin/java" || { echo "error: Run macOSApp/build-backend.sh before building"; exit 1; }\nrm -rf "$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/BackendBundle"\nditto "$SRCROOT/BackendBundle" "$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/BackendBundle"\n'
    phases.append(add('copyui','PBXShellScriptBuildPhase',alwaysOutOfDate='1',buildActionMask='2147483647',files='()',inputPaths='()',outputPaths='()',name=Q('Prepare shared UI and backend'),runOnlyForDeploymentPostprocessing='0',shellPath='/bin/sh',shellScript=Q(script)))
    common={'SDKROOT':'iphoneos' if ios else 'macosx','SWIFT_VERSION':'5.0','CLANG_ENABLE_MODULES':'YES','ENABLE_USER_SCRIPT_SANDBOXING':'NO',('IPHONEOS_DEPLOYMENT_TARGET' if ios else 'MACOSX_DEPLOYMENT_TARGET'):('16.0' if ios else '12.0')}
    target={'PRODUCT_NAME':Q(name),'PRODUCT_BUNDLE_IDENTIFIER':'com.umovie.app.'+('ios' if ios else 'macos'),'MARKETING_VERSION':'1.0.6','CURRENT_PROJECT_VERSION':'25','INFOPLIST_FILE':'Info.plist','GENERATE_INFOPLIST_FILE':'NO','CODE_SIGN_STYLE':'Automatic','ASSETCATALOG_COMPILER_APPICON_NAME':'AppIcon','SWIFT_EMIT_LOC_STRINGS':'NO'}
    if ios:target.update({'"CODE_SIGN_ENTITLEMENTS[sdk=iphoneos*]"':Q('$(YOUMU_MULTICAST_ENTITLEMENTS)'), 'YOUMU_MULTICAST_ENTITLEMENTS':Q('YouMu.entitlements')});target.update(TARGETED_DEVICE_FAMILY=Q('1,2'),SUPPORTED_PLATFORMS=Q('iphoneos iphonesimulator'),LD_RUNPATH_SEARCH_PATHS=Q('$(inherited) @executable_path/Frameworks'))
    else:target.update(ENABLE_APP_SANDBOX='NO',LD_RUNPATH_SEARCH_PATHS=Q('$(inherited) @executable_path/../Frameworks'))
    def cfglist(kind,settings):
        ids=[]
        for config in ['Debug','Release']:
            ss={**settings,'SWIFT_OPTIMIZATION_LEVEL':Q('-Onone' if config=='Debug' else '-O')}
            ids.append(add(kind+config,'XCBuildConfiguration',buildSettings='{'+''.join(k+' = '+v+'; ' for k,v in ss.items())+'}',name=config))
        return add(kind+'list','XCConfigurationList',buildConfigurations=arr(ids),defaultConfigurationIsVisible='0',defaultConfigurationName='Release')
    tid=add('target','PBXNativeTarget',buildConfigurationList=cfglist('target',target),buildPhases=arr(phases),buildRules='()',dependencies='()',name=name,productName=name,productReference=product,productType='"com.apple.product-type.application"',packageProductDependencies=arr(pkgprod))
    pid=add('project','PBXProject',attributes='{LastUpgradeCheck = 1600;}',buildConfigurationList=cfglist('project',common),compatibilityVersion='"Xcode 14.0"',developmentRegion='en',hasScannedForEncodings='0',knownRegions='(en, Base, "zh-Hans")',mainGroup=group,productRefGroup=products,projectDirPath='""',projectRoot='""',targets=arr([tid]),packageReferences=arr(package))
    (proj/'project.pbxproj').write_text('// !$*UTF8*$!\n{\narchiveVersion = 1;\nclasses = {};\nobjectVersion = 56;\nobjects = {\n'+''.join(i+' = {\n'+''.join(k+' = '+v+';\n' for k,v in o.items())+'};\n' for i,o in objects.items())+'};\nrootObject = '+pid+';\n}\n')
    scheme=proj/'xcshareddata/xcschemes';scheme.mkdir(parents=True,exist_ok=True);br=f'<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="{tid}" BuildableName="{name}.app" BlueprintName="{name}" ReferencedContainer="container:YouMu.xcodeproj"/>'
    (scheme/(name+'.xcscheme')).write_text(f'<?xml version="1.0" encoding="UTF-8"?><Scheme LastUpgradeVersion="1600" version="1.7"><BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES"><BuildActionEntries><BuildActionEntry buildForTesting="YES" buildForRunning="YES" buildForProfiling="YES" buildForArchiving="YES" buildForAnalyzing="YES">{br}</BuildActionEntry></BuildActionEntries></BuildAction><LaunchAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB" launchStyle="0" useCustomWorkingDirectory="NO" ignoresPersistentStateOnLaunch="NO" debugDocumentVersioning="YES" allowLocationSimulation="YES"><BuildableProductRunnable runnableDebuggingMode="0">{br}</BuildableProductRunnable></LaunchAction><ProfileAction buildConfiguration="Release"><BuildableProductRunnable runnableDebuggingMode="0">{br}</BuildableProductRunnable></ProfileAction><AnalyzeAction buildConfiguration="Debug"/><ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="YES"/></Scheme>')
    info={'CFBundleDevelopmentRegion':'$(DEVELOPMENT_LANGUAGE)','CFBundleDisplayName':'优幕','CFBundleExecutable':'$(EXECUTABLE_NAME)','CFBundleIdentifier':'$(PRODUCT_BUNDLE_IDENTIFIER)','CFBundleInfoDictionaryVersion':'6.0','CFBundleName':'$(PRODUCT_NAME)','CFBundlePackageType':'APPL','CFBundleShortVersionString':'$(MARKETING_VERSION)','CFBundleVersion':'$(CURRENT_PROJECT_VERSION)','NSAppTransportSecurity':{'NSAllowsArbitraryLoads':True},'NSLocalNetworkUsageDescription':'用于发现同一局域网中的 DLNA 电视、控制投屏及传输媒体。'}
    if ios:info.update(LSRequiresIPhoneOS=True,UILaunchScreen={},UISupportedInterfaceOrientations=['UIInterfaceOrientationPortrait','UIInterfaceOrientationLandscapeLeft','UIInterfaceOrientationLandscapeRight'], **{'UISupportedInterfaceOrientations~ipad':['UIInterfaceOrientationPortrait','UIInterfaceOrientationPortraitUpsideDown','UIInterfaceOrientationLandscapeLeft','UIInterfaceOrientationLandscapeRight']})
    else:info.update(NSHighResolutionCapable=True,LSMinimumSystemVersion='$(MACOSX_DEPLOYMENT_TARGET)',NSPrincipalClass='NSApplication')
    (folder/'Info.plist').write_bytes(plistlib.dumps(info))
    assets=folder/'Assets.xcassets';icons=assets/'AppIcon.appiconset';icons.mkdir(parents=True,exist_ok=True);(assets/'Contents.json').write_text(json.dumps({'info':{'author':'xcode','version':1}}));im=Image.open(R/'desktopApp/src/main/resources/youmu-icon.png').convert('RGBA');entries=[]
    if ios:
        bg=Image.new('RGBA',(1024,1024),'#15191e');bg.alpha_composite(im.resize((1024,1024),Image.Resampling.LANCZOS));bg.convert('RGB').save(icons/'icon-1024.png');entries=[{'filename':'icon-1024.png','idiom':'universal','platform':'ios','size':'1024x1024'}]
    else:
        for size in [16,32,128,256,512]:
            for scale in [1,2]:
                file=f'icon-{size}@{scale}x.png';im.resize((size*scale,size*scale),Image.Resampling.LANCZOS).save(icons/file);entries.append({'filename':file,'idiom':'mac','size':f'{size}x{size}','scale':f'{scale}x'})
    (icons/'Contents.json').write_text(json.dumps({'images':entries,'info':{'author':'xcode','version':1}},indent=2))
